const TelegramBot = require('node-telegram-bot-api');
const puppeteer = require('puppeteer');
const fs = require('fs');
const path = require('path');
const http = require('http');

// Render / Netlify Keep-Alive Server (Isse render nahi soyega)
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
const FIXED_DISTRICT = 'Shahjahanpur';

function resetSession(chatId) {
    userSessions.delete(chatId);
}

// Common Puppeteer Launch Configuration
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

// Helper: Virtual On-Screen Keypad Buttons Clicks (Hindi & Numbers clicker)
async function typeUsingVirtualKeypad(page, textToType) {
    const chars = textToType.split('');
    for (let char of chars) {
        await page.evaluate((c) => {
            const buttons = Array.from(document.querySelectorAll('button, td, div, span, a, input[type="button"]'));
            const btn = buttons.find(el => el.textContent.trim() === c && el.children.length === 0);
            if (btn) btn.click();
        }, char);
        await new Promise(r => setTimeout(r, 200));
    }
}

// Helper: Perform Common Search Steps (Bina Search Box Ke Direct Click)
async function performNavigationAndSearch(page, session) {
    await page.goto('https://upbhulekh.gov.in/public/v_khatauni.jsp', { waitUntil: 'domcontentloaded', timeout: 60000 });

    // Yeh ek super-smart clicker hai jo screen par text dhoondh kar us par click karta hai
    const clickText = async (texts) => {
        await page.waitForFunction((searchTexts) => {
            const elements = Array.from(document.querySelectorAll('td, li, a, span, div, option'));
            
            // 1. Pehle exact matching text dhoondho
            for (let el of elements) {
                if (el.textContent && el.offsetParent !== null) { 
                    const elText = el.textContent.trim().toLowerCase();
                    if (searchTexts.some(t => elText === t.toLowerCase())) {
                        el.click();
                        return true;
                    }
                }
            }
            
            // 2. Agar exact na mile, toh milta-julta (partial) text dhoondho
            for (let el of elements) {
                if (el.textContent && el.offsetParent !== null) { 
                    const elText = el.textContent.trim().toLowerCase();
                    if (searchTexts.some(t => elText.includes(t.toLowerCase()))) {
                        el.click();
                        return true;
                    }
                }
            }
            return false;
        }, { timeout: 30000 }, texts);
        await new Promise(r => setTimeout(r, 1500)); // Click karne ke baad thoda wait (AJAX load hone ke liye)
    };

    // 1. Zila (District) Select Karein (Hindi & English dono support)
    await clickText(['Shahjahanpur', 'शाहजहांपुर', 'शाहजहाँपुर']);

    // 2. Tehsil Select Karein
    await clickText([session.tehsil]);

    // 3. Gaon Select Karein
    await clickText([session.village]);

    // 4. Tab Selection & Virtual Keypad Click Logic
    if (session.searchType === 'GATA') {
        await clickText(['गटा संख्या', 'खसरा', 'Gata']);
        await new Promise(r => setTimeout(r, 1000));
        await typeUsingVirtualKeypad(page, session.searchValue);
    } else if (session.searchType === 'KHATA') {
        await clickText(['खाता संख्या', 'Khata']);
        await new Promise(r => setTimeout(r, 1000));
        await typeUsingVirtualKeypad(page, session.searchValue);
    } else if (session.searchType === 'NAME') {
        await clickText(['खातेदार के नाम', 'Name']);
        await new Promise(r => setTimeout(r, 1000));
        await typeUsingVirtualKeypad(page, session.searchValue);
    }

    await new Promise(r => setTimeout(r, 1000));

    // 5. Click "khoje" / Search Button
    await page.evaluate(() => {
        const searchBtns = Array.from(document.querySelectorAll('button, input[type="button"], a, td'));
        const btn = searchBtns.find(el => el.textContent.trim() === 'खोजें' || (el.value && el.value.trim() === 'खोजें'));
        if (btn) btn.click();
    });

    await new Promise(r => setTimeout(r, 2000));
}

// ============================================
// Telegram Flow Handlers
// ============================================

bot.onText(/\/start/, (msg) => {
    const chatId = msg.chat.id;
    userSessions.set(chatId, { step: 'AWAITING_TEHSIL' });
    bot.sendMessage(chatId, `🙏 **UP Bhulekh Bot me aapka swagat hai.**\n\nZila: **${FIXED_DISTRICT}** (Fixed)\n\nKripya apni **Tehsil** ka naam type karke bhejein:`);
});

bot.on('message', async (msg) => {
    const chatId = msg.chat.id;
    const text = msg.text ? msg.text.trim() : '';

    if (!text || text.startsWith('/')) return;

    const session = userSessions.get(chatId);
    if (!session) return bot.sendMessage(chatId, "Kripya pehle /start command bhejein.");

    if (session.step === 'AWAITING_TEHSIL') {
        session.tehsil = text;
        session.step = 'AWAITING_VILLAGE';
        userSessions.set(chatId, session);
        return bot.sendMessage(chatId, `Tehsil **"${text}"** save ho gayi.\n\nAb apne **Gaon (Village)** ka naam type karke bhejein:`);
    }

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
            console.error('Scraping Error:', error.message);
            bot.sendMessage(chatId, `⚠️ Website automation me dikkat aayi:\n${error.message}\n\nKripya /start dobara karein.`);
            resetSession(chatId);
        }
        return;
    }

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
            if (fs.existsSync(pdfPath)) fs.unlinkSync(pdfPath);
            resetSession(chatId);
        } catch (error) {
            console.error('PDF Error:', error.message);
            bot.sendMessage(chatId, "❌ PDF generate karne me error aaya. Kripya dobara koshish karein.");
            resetSession(chatId);
        }
    }
});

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

// ============================================
// Core Data Fetching Functions
// ============================================

async function fetchMatchingRecords(session) {
    const browser = await getBrowser();
    const page = await browser.newPage();
    await page.setViewport({ width: 1280, height: 800 });

    try {
        await performNavigationAndSearch(page, session);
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
        await performNavigationAndSearch(page, session);
        await page.evaluate((targetIndex) => {
            const listElements = Array.from(document.querySelectorAll('#record_list tr, .search-result-item, #select_table tr'));
            if (listElements[targetIndex]) {
                const clickable = listElements[targetIndex].querySelector('input, a') || listElements[targetIndex];
                clickable.click();
            }
        }, selectedRecord.id);
        
        await new Promise(r => setTimeout(r, 1000));
        
        await page.evaluate(() => {
            const btns = Array.from(document.querySelectorAll('button, input[type="button"], a, input[type="submit"]'));
            const btn = btns.find(el => el.textContent.includes('उद्धरण') || (el.value && el.value.includes('उद्धरण')));
            if (btn) btn.click();
        });
        
        await new Promise(r => setTimeout(r, 3000));
        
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
