const TelegramBot = require('node-telegram-bot-api');
const puppeteer = require('puppeteer');
const fs = require('fs');
const path = require('path');
const http = require('http');

// Render / Cloud host ko awake rakhne ke liye HTTP Server
const PORT = process.env.PORT || 3000;
http.createServer((req, res) => {
    res.writeHead(200, { 'Content-Type': 'text/plain' });
    res.end('UP Bhulekh Telegram Bot is Active & Running 24/7!\n');
}).listen(PORT, () => {
    console.log(`Server running on port ${PORT}`);
});

// Environment variable se token lein ya direct fallback karein
const BOT_TOKEN = process.env.BOT_TOKEN || 'YOUR_TELEGRAM_BOT_TOKEN_HERE';
const bot = new TelegramBot(BOT_TOKEN, { polling: true });

// User Session Management Map
const userSessions = new Map();

// Fixed District
const FIXED_DISTRICT = 'Shahjahanpur';

// Reset User State
function resetSession(chatId) {
    userSessions.delete(chatId);
}

// Common Puppeteer Launch Configuration (Render & Cloud Friendly)
const getBrowser = async () => {
    return await puppeteer.launch({
        headless: "new",
        args: [
            '--no-sandbox',
            '--disable-setuid-sandbox',
            '--disable-dev-shm-usage',
            '--disable-accelerated-2d-canvas',
            '--no-first-run',
            '--no-zygote',
            '--single-process',
            '--disable-gpu'
        ]
    });
};

// 1. /start Command
bot.onText(/\/start/, (msg) => {
    const chatId = msg.chat.id;
    userSessions.set(chatId, { step: 'AWAITING_TEHSIL' });

    bot.sendMessage(
        chatId,
        `🙏 **UP Bhulekh Bot me aapka swagat hai.**\n\nZila: **${FIXED_DISTRICT}** (Fixed)\n\nKripya apni **Tehsil** ka naam type karke bhejein:`
    );
});

// 2. Incoming Messages Handler
bot.on('message', async (msg) => {
    const chatId = msg.chat.id;
    const text = msg.text ? msg.text.trim() : '';

    if (!text || text.startsWith('/')) return;

    const session = userSessions.get(chatId);
    if (!session) {
        return bot.sendMessage(chatId, "Kripya pehle /start command bhejein.");
    }

    // Step 1: Tehsil Input
    if (session.step === 'AWAITING_TEHSIL') {
        session.tehsil = text;
        session.step = 'AWAITING_VILLAGE';
        userSessions.set(chatId, session);

        return bot.sendMessage(chatId, `Tehsil **"${text}"** save ho gayi.\n\nAb apne **Gaon (Village)** ka naam type karke bhejein:`);
    }

    // Step 2: Village Input
    if (session.step === 'AWAITING_VILLAGE') {
        session.village = text;
        session.step = 'AWAITING_SEARCH_TYPE';
        userSessions.set(chatId, session);

        const opts = {
            reply_markup: {
                inline_keyboard: [
                    [{ text: '🔢 Gata Number dwara', callback_data: 'search_gata' }],
                    [{ text: '📜 Khata Number dwara', callback_data: 'search_khata' }],
                    [{ text: '👤 Naam dwara', callback_data: 'search_name' }]
                ]
            }
        };

        return bot.sendMessage(chatId, `Gaon **"${text}"** select hua.\n\nAap Khatauni kis tarah dhoondhna chahte hain?`, opts);
    }

    // Step 3: Search Value & Records Fetching
    if (session.step === 'AWAITING_SEARCH_VALUE') {
        session.searchValue = text;
        bot.sendMessage(chatId, `🔍 UP Bhulekh website par details search ki ja rahi hain... Kripya thoda wait karein.`);

        try {
            const results = await fetchMatchingRecords(session);
            if (!results || results.length === 0) {
                bot.sendMessage(chatId, "❌ Koi matching record nahi mila. Kripya /start karke dobara try karein.");
                resetSession(chatId);
                return;
            }

            session.results = results;
            session.step = 'AWAITING_SELECTION';
            userSessions.set(chatId, session);

            let messageText = "📋 **Matching Records ki list:**\n\n";
            results.forEach((item, index) => {
                messageText += `${index + 1}. ${item.label}\n`;
            });
            messageText += "\nKripya apne record ka **Sahi Number** (e.g., 1, 2) reply mein bhejein:";

            bot.sendMessage(chatId, messageText);
        } catch (error) {
            console.error('Fetch Error:', error);
            bot.sendMessage(chatId, "⚠️ Website automation me dikkat aayi. Kripya details check karke /start dobara karein.");
            resetSession(chatId);
        }
        return;
    }

    // Step 4: Final Selection & PDF Generation
    if (session.step === 'AWAITING_SELECTION') {
        const choiceIndex = parseInt(text) - 1;
        if (isNaN(choiceIndex) || choiceIndex < 0 || choiceIndex >= session.results.length) {
            return bot.sendMessage(chatId, `❌ Galat number. Kripya 1 se ${session.results.length} ke beech ka number bhejein.`);
        }

        const selectedRecord = session.results[choiceIndex];
        bot.sendMessage(chatId, `📄 Khatauni PDF generate ki ja rahi hai...`);

        try {
            const pdfPath = await generateKhatauniPDF(session, selectedRecord);
            
            await bot.sendDocument(chatId, pdfPath, {
                caption: `✅ **Khatauni PDF Generated**\n\nZila: ${FIXED_DISTRICT}\nTehsil: ${session.tehsil}\nGaon: ${session.village}`
            });

            if (fs.existsSync(pdfPath)) {
                fs.unlinkSync(pdfPath);
            }

            resetSession(chatId);
        } catch (error) {
            console.error('PDF Generation Error:', error);
            bot.sendMessage(chatId, "❌ PDF generate karne me error aaya. Kripya dobara koshish karein.");
            resetSession(chatId);
        }
    }
});

// 3. Callback Queries (Inline Keyboards)
bot.on('callback_query', (query) => {
    const chatId = query.message.chat.id;
    const session = userSessions.get(chatId);

    if (!session || session.step !== 'AWAITING_SEARCH_TYPE') return;

    let searchTypePrompt = '';
    if (query.data === 'search_gata') {
        session.searchType = 'GATA';
        searchTypePrompt = 'Kripya apna **Gata / Khasra Number** type karke bhejein:';
    } else if (query.data === 'search_khata') {
        session.searchType = 'KHATA';
        searchTypePrompt = 'Kripya apna **Khata Number** type karke bhejein:';
    } else if (query.data === 'search_name') {
        session.searchType = 'NAME';
        searchTypePrompt = 'Kripya **Naam ke shuruati akshar** type karke bhejein:';
    }

    session.step = 'AWAITING_SEARCH_VALUE';
    userSessions.set(chatId, session);

    bot.answerCallbackQuery(query.id);
    bot.sendMessage(chatId, searchTypePrompt);
});

// -------------------------------------------------------------
// Puppeteer Automation Functions
// -------------------------------------------------------------

async function fetchMatchingRecords(session) {
    const browser = await getBrowser();
    const page = await browser.newPage();
    await page.setViewport({ width: 1280, height: 800 });

    try {
        await page.goto('https://upbhulekh.gov.in/public/v_khatauni.jsp', { waitUntil: 'networkidle2', timeout: 30000 });

        // Select District
        await page.waitForSelector('input[placeholder="Search District..."]', { timeout: 15000 });
        await page.type('input[placeholder="Search District..."]', FIXED_DISTRICT);
        await page.evaluate((districtName) => {
            const rows = Array.from(document.querySelectorAll('#districtTable td, #district_table td'));
            const match = rows.find(el => el.textContent.trim().toLowerCase().includes(districtName.toLowerCase()));
            if (match) match.click();
        }, FIXED_DISTRICT);

        await new Promise(r => setTimeout(r, 1500));

        // Select Tehsil
        await page.waitForSelector('input[placeholder="Search Tehsil..."]', { timeout: 15000 });
        await page.type('input[placeholder="Search Tehsil..."]', session.tehsil);
        await page.evaluate((tehsilName) => {
            const rows = Array.from(document.querySelectorAll('#tehsilTable td, #tehsil_table td'));
            const match = rows.find(el => el.textContent.trim().toLowerCase().includes(tehsilName.toLowerCase()));
            if (match) match.click();
        }, session.tehsil);

        await new Promise(r => setTimeout(r, 1500));

        // Select Village
        await page.waitForSelector('input[placeholder*="Search Village"], input[placeholder*="gaon"], #village_search', { timeout: 15000 });
        const villageInput = await page.$('input[placeholder*="Search Village"], input[placeholder*="gaon"], #village_search');
        if (villageInput) {
            await villageInput.type(session.village);
        }
        await page.evaluate((villageName) => {
            const rows = Array.from(document.querySelectorAll('#villageTable td, #village_table td'));
            const match = rows.find(el => el.textContent.trim().toLowerCase().includes(villageName.toLowerCase()));
            if (match) match.click();
        }, session.village);

        await new Promise(r => setTimeout(r, 1500));

        // Select Tab based on Search Type
        if (session.searchType === 'GATA') {
            await page.click('#gata_tab, #tab1, a[href*="gata"]').catch(() => {});
            await page.type('#gata_input, input[name="gata"]', session.searchValue);
        } else if (session.searchType === 'KHATA') {
            await page.click('#khata_tab, #tab2, a[href*="khata"]').catch(() => {});
            await page.type('#khata_input, input[name="khata"]', session.searchValue);
        } else if (session.searchType === 'NAME') {
            await page.click('#name_tab, #tab3, a[href*="name"]').catch(() => {});
            await page.type('#name_input, input[name="name"]', session.searchValue);
        }

        // Click Search Button
        await page.click('#search_btn, button.search-btn, input[value="खोजें"]').catch(() => {});
        await new Promise(r => setTimeout(r, 2000));

        // Extract Search Results List
        const records = await page.evaluate(() => {
            const listElements = Array.from(document.querySelectorAll('#record_list tr, .search-result-item, #select_table tr'));
            return listElements.map((el, index) => ({
                id: index,
                label: el.textContent.replace(/\s+/g, ' ').trim()
            })).filter(item => item.label.length > 0);
        });

        await browser.close();
        return records;

    } catch (err) {
        await browser.close();
        throw err;
    }
}

async function generateKhatauniPDF(session, selectedRecord) {
    const browser = await getBrowser();
    const page = await browser.newPage();
    await page.setViewport({ width: 1280, height: 1024 });

    try {
        await page.goto('https://upbhulekh.gov.in/public/v_khatauni.jsp', { waitUntil: 'networkidle2', timeout: 30000 });

        // Step 1: District
        await page.type('input[placeholder="Search District..."]', FIXED_DISTRICT);
        await page.evaluate((d) => {
            const rows = Array.from(document.querySelectorAll('#districtTable td, #district_table td'));
            const match = rows.find(el => el.textContent.trim().toLowerCase().includes(d.toLowerCase()));
            if (match) match.click();
        }, FIXED_DISTRICT);
        await new Promise(r => setTimeout(r, 1000));

        // Step 2: Tehsil
        await page.type('input[placeholder="Search Tehsil..."]', session.tehsil);
        await page.evaluate((t) => {
            const rows = Array.from(document.querySelectorAll('#tehsilTable td, #tehsil_table td'));
            const match = rows.find(el => el.textContent.trim().toLowerCase().includes(t.toLowerCase()));
            if (match) match.click();
        }, session.tehsil);
        await new Promise(r => setTimeout(r, 1000));

        // Step 3: Village
        const villageInput = await page.$('input[placeholder*="Search Village"], input[placeholder*="gaon"], #village_search');
        if (villageInput) await villageInput.type(session.village);
        await page.evaluate((v) => {
            const rows = Array.from(document.querySelectorAll('#villageTable td, #village_table td'));
            const match = rows.find(el => el.textContent.trim().toLowerCase().includes(v.toLowerCase()));
            if (match) match.click();
        }, session.village);
        await new Promise(r => setTimeout(r, 1000));

        // Click on chosen option index
        await page.evaluate((targetIndex) => {
            const listElements = Array.from(document.querySelectorAll('#record_list tr, .search-result-item, #select_table tr'));
            if (listElements[targetIndex]) {
                const clickable = listElements[targetIndex].querySelector('input, a') || listElements[targetIndex];
                clickable.click();
            }
        }, selectedRecord.id);

        await new Promise(r => setTimeout(r, 1000));

        // View Khatauni
        await page.click('#view_btn, .view-khatauni-btn, input[value="उद्धरण देखें"]').catch(() => {});
        await new Promise(r => setTimeout(r, 3000));

        // Print page to PDF
        const pdfFileName = `Khatauni_${Date.now()}.pdf`;
        const pdfPath = path.join(__dirname, pdfFileName);

        await page.pdf({
            path: pdfPath,
            format: 'A4',
            printBackground: true,
            margin: { top: '20px', right: '20px', bottom: '20px', left: '20px' }
        });

        await browser.close();
        return pdfPath;

    } catch (err) {
        await browser.close();
        throw err;
    }
}
