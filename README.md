# CuTe Learning

**Every child needs someone to think with.**

CuTe Learning (Curious Team Learning) offers 1:1 online homeschooling for children aged 4 to 19: one teacher, one child, up to 3 hours a day. Children learn at their own pace and take recognised Class 10 and 12 exams through NIOS or Cambridge.

This repository is the platform behind it. Families join, pay, attend classes and follow progress here, and our team runs admissions, teaching and follow-ups from the same app.

[Website](https://curiousteamlearning.com) · [App](https://app.curiousteamlearning.com)

## Why we built it

We are based in Kota, Rajasthan, a city known for exam coaching, where we kept meeting students who worked for hours and had stopped asking "why?". They did not lack ability. They were exhausted. You can share information with a hundred children at once, but you can only truly listen to one.

That idea shaped the product:

- **Listening comes first.** Admission is a conversation in six stages, not a sign-up form.
- **Parents see the real problems.** They can follow syllabus progress and reports instead of a "can do better".
- **Community over competition.** The social feed gives nobody a boost for their role.
- **Families can be anywhere.** Times are saved in UTC and shown in each person's own time zone.

## What it does

**For families and students**

- **1:1 classes:** scheduling with Google Calendar and Meet, reminders, and class recordings.
- **Admissions:** discovery call booking, assessment, a personal plan, first classes, confirmation and observation.
- **Payments:** PhonePe checkout. Every payment is confirmed with PhonePe before it counts, and refunds can be requested in the app.
- **Syllabus Tracker:** over 100 ready syllabuses (CBSE, ICSE, NIOS, Cambridge and entrance exams), with progress, sharing, and import from a photo of a contents page.
- **Community feed:** posts, comments, messages and a feed that learns what each person likes. It compares posts by meaning, in Hindi and English, with a small model that runs on our own server.

**For the team**

- **CRM:** leads from the website, bookings and WhatsApp in one pipeline, with tasks.
- **WhatsApp inbox:** live chats, message templates and automatic follow-ups through the WhatsApp Cloud API.
- **Publishing:** blogs and scheduled posts to LinkedIn and Facebook.
- **Internship portal:** applications, offer letters and certificates.

**On the website**

- **Chatbot:** reads our website, stores it in a vector database and answers parents' questions from that content (retrieval-augmented generation).

The app installs on phones and computers as a PWA, with push notifications.

## Tech stack

| Part | Built with |
| --- | --- |
| Web app (`client/`) | React 19, TypeScript, Vite, Tailwind CSS, MUI, Tiptap, Socket.IO |
| API (`server/`) | Node.js, Express 5, MongoDB with Mongoose, Socket.IO, JWT, node-cron |
| Chatbot (`chatbot/`) | Node.js, Gemini, ChromaDB, Cheerio, Socket.IO |
| Email (`cute-mail-service/`) | Nodemailer in a Vercel function |
| Integrations | Google Calendar, Meet and Drive, PhonePe, WhatsApp Cloud API, LinkedIn, Facebook, YouTube, Cloudinary |
| Hosting | Vercel for the web app, Docker on a Hetzner server for the API, deployed by GitHub Actions |

## Who built it

**Lavish Sharma** ([@lavish190](https://github.com/lavish190)), co-founder and lead developer. I lead the product and its engineering: the admissions flow, CRM, WhatsApp inbox, syllabus tools, integrations and deployment. I have also taught for 10 years. Since December 2026 I have used Claude Code as a coding assistant, and its commits are labelled in the history.

**Our interns** built important parts of this project, which began as a fork of [Aakash's repository](https://github.com/aki707/project_codru):

- **Aakash Chauhan** ([@aki707](https://github.com/aki707)): started the original repository
- **Anirudh Pratap Singh** ([@21anirudh](https://github.com/21anirudh)): the first backend, sign-in and admin screens
- **Aaryan Vijayvargiya** ([@Aaryanvijay12345](https://github.com/Aaryanvijay12345)): the first dashboard, sign-in and course screens
- [@Futurestar7891](https://github.com/Futurestar7891): navigation, profile and early blog pages
- [@yudhi50](https://github.com/yudhi50): admission page and animated screens
- [@gopeshkumarjangid](https://github.com/gopeshkumarjangid): contact, about and password pages
- **yashyogi2004**: the chatbot and contact forms
- **Riya Bansal** ([@Riyaban583](https://github.com/Riyaban583)): PhonePe payments
- **Akshat** ([@Akshatsrii](https://github.com/Akshatsrii)): early Docker and Hetzner deployment work

## Run it locally

You need Node.js 20.19 or newer (22.12 or newer if you are on version 22) and a MongoDB database.

**1. API** (http://localhost:8080)

```bash
cd server
npm install
```

Create `server/.env`:

```env
PORT=8080
DATABASE=your_mongodb_connection_string
TOKEN_SECRET=any_long_random_text
FRONTEND_URL=http://localhost:5173
GOOGLE_CLIENT_EMAIL=your_google_service_account_email
GOOGLE_PRIVATE_KEY="your_google_service_account_private_key"
```

```bash
npm start
```

The two Google values must be set for the server to start. Email codes, payments, WhatsApp, social posting and image uploads each need their own keys and stay off without them. Creating an account needs the email service, because sign-up sends a code.

**2. Web app** (http://localhost:5173)

```bash
cd client
npm install
echo "VITE_API=http://localhost:8080" > .env
npm run dev
```

**3. Chatbot** (optional, http://localhost:3000)

Create `chatbot/.env` with `GOOGLE_API_KEY`, `CHROMADB_API_KEY`, `TENANT`, `DATABASE` (the ChromaDB one) and `CLIENT_URL`, then:

```bash
cd chatbot
npm install
node Server.js
```

## License

[MIT](LICENSE)
