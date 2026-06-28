<div align="center">

# 🎲 Housie Game - Multiplayer Tambola Platform

A modern, real-time multiplayer implementation of the classic Housie (Tambola/Bingo) game. Built with WebSockets for instant state synchronization, secure user profiles, and interactive tickets.

[![React](https://img.shields.io/badge/Frontend-React%20%2F%20Vite-61DAFB?style=flat-square&logo=react)](https://react.dev)
[![Node.js](https://img.shields.io/badge/Backend-Node%20%2F%20Express-339933?style=flat-square&logo=nodedotjs)](https://nodejs.org)
[![MongoDB](https://img.shields.io/badge/Database-MongoDB-47A248?style=flat-square&logo=mongodb)](https://www.mongodb.com)
[![Socket.IO](https://img.shields.io/badge/Real--time-Socket.IO-010101?style=flat-square&logo=socketdotio)](https://socket.io)
[![Tailwind CSS](https://img.shields.io/badge/Styling-Tailwind%20CSS-38B2AC?style=flat-square&logo=tailwindcss)](https://tailwindcss.com)

</div>

---

## 🌟 Key Features

- **Real-Time Multiplayer Lobby**: Create or join game rooms using unique lobby IDs. Chat with players, see active connections, and synchronize game starts.
- **Dynamic Ticket Generation**: Automatically generates randomized, valid Tambola tickets complying with standard ticket layout rules (3 rows, 9 columns, 5 numbers per row).
- **Auto-Calling & Board Sync**: Centralized host screen that calls numbers automatically with configurable speech/audio call-out speeds, updating all players' boards instantly.
- **Auto Claim Verification**: Players can submit claims (Early Five, Top Line, Middle Line, Bottom Line, Full House) which are programmatically verified by the backend server to eliminate false claims.
- **User Authentication**: Secure signup and login powered by JWT authentication and bcrypt password hashing.

---

## 🏗️ System Architecture

```
houseee-game/
├── frontend/          # React + Vite client app
│   ├── src/
│   │   ├── components/# Game board, ticket, and chat components
│   │   ├── context/   # Auth and WebSocket connection states
│   │   └── main.jsx
│   └── package.json
│
├── backend/           # Node.js + Express API & Socket server
│   ├── index.js       # Main server initialization & room managers
│   ├── utils/         # Helper functions for ticket generation & claim validation
│   └── package.json
│
└── render.yaml        # Infrastructure blueprint for one-click deployment
```

---

## 🚀 Setup & Execution

### Prerequisites
- Node.js (v16+)
- MongoDB instance (local server or Atlas connection string)

### 1. Database Setup
Create a `.env` file in the `backend` folder:
```env
MONGODB_URI=mongodb+srv://username:password@cluster.mongodb.net/housie
JWT_SECRET=supersecretjwtkeyforhousie
PORT=5000
```

### 2. Launch the Backend
```bash
cd backend
npm install
npm run dev
```
The server starts on `http://localhost:5000`.

### 3. Launch the Frontend
```bash
cd ../frontend
npm install
npm run dev
```
Open `http://localhost:5173` to launch the client.

---

## ☁️ Deployment

This project contains a unified `render.yaml` configuration to set up a production Node service hosting both the static frontend React app and backend WebSocket processes on Render.
