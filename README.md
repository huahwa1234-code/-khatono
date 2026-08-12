# UP Bhulekh Telegram Bot (Shahjahanpur Fixed)

Ye project Node.js aur Puppeteer ka use karke UP Bhulekh website (upbhulekh.gov.in) se Khatauni PDF extract karta hai aur Telegram Bot dwara user ko bhejta hai.

## Features & Highlights
1. **Shahjahanpur Fixed**: Bot start hote hi automatic Shahjahanpur select karta hai aur user se Tehsil poochhta hai.
2. **Interactive Search**: Gata Number, Khata Number, ya Naam se search option deta hai.
3. **24/7 Deployment Ready**:
   - Built-in HTTP server included (Ping keep-alive capability).
   - Render & Cloud Optimized Chromium flags included.
   - Zero sleep configuration via Render **Background Worker** or **Web Service + UptimeRobot**.

## Setup & Deployment Instructions

### Local Run
1. Unzip the project.
2. Open terminal in the project folder.
3. Install dependencies:
   ```bash
   npm install
   ```
4. Set your Telegram Bot Token in `bot.js` or set as Environment Variable `BOT_TOKEN`.
5. Start the bot:
   ```bash
   npm start
   ```

### Render Deployment (24/7 Free, No Sleep)
1. GitHub par code push karein.
2. [Render.com](https://render.com) par jayein.
3. Choose **Background Worker** (Recommended - Never Sleeps) or **Web Service**.
4. Set Build Command: `npm install`
5. Set Start Command: `npm start`
6. Environment Variables me add karein:
   - `BOT_TOKEN` = `YOUR_TELEGRAM_BOT_TOKEN`
7. If using Web Service, set up a free monitor on [UptimeRobot](https://uptimerobot.com) to ping your Render URL every 5 minutes.
