// One place that describes every game in the hub.
export const GAMES = [
    { key: 'houseee', route: '/room', title: 'Tambola', subtitle: 'Live number calling with friends', players: '2–20', category: 'party', accent: '#22c55e', from: '#064e3b', to: '#16a34a', featured: true, howTo: 'Buy up to 3 tickets, numbers are called live, tap them on your ticket and claim Early 5, lines or Full House before anyone else.' },
    { key: 'ludo', cpu: 3, pass: 4, route: '/ludo', title: 'Ludo', subtitle: 'Race all four home', players: '2–4', category: 'board', accent: '#a855f7', from: '#3b0764', to: '#9333ea', howTo: 'Roll a 6 to leave base, cut opponents to send them home and get all four tokens to the centre first.' },
    { key: 'snakesladders', cpu: 3, pass: 4, route: '/snakesladders', title: 'Snakes & Ladders', subtitle: 'Climb, slide, win', players: '2–6', category: 'board', accent: '#22c55e', from: '#14532d', to: '#65a30d', howTo: 'Roll the dice and race to 100. Ladders lift you up, snakes drop you down.' },
    { key: 'tictactoe', cpu: 1, route: '/tictactoe', title: 'Tic Tac Toe', subtitle: 'Classic X vs O', players: '2', category: 'board', accent: '#3b82f6', from: '#172554', to: '#2563eb', howTo: 'Take turns placing X and O. Three in a row wins.' },
    { key: 'sos', cpu: 1, route: '/sos', title: 'SOS', subtitle: 'Spell it, score it', players: '2', category: 'board', accent: '#ef4444', from: '#450a0a', to: '#dc2626', howTo: 'Place S or O. Every S-O-S you complete scores a point and gives you another turn.' },
    { key: 'blockblast', route: '/blockblast', solo: true, title: 'Block Burst', subtitle: 'Fill rows, chase combos', players: '1+', category: 'solo', accent: '#f97316', from: '#431407', to: '#ea580c', howTo: 'Drag blocks onto the 8×8 board. Fill a row or column to burst it for points.' },
    { key: 'bubbleshooter', route: '/bubbleshooter', solo: true, title: 'Bubble Shooter', subtitle: 'Aim, bank, pop', players: '1', category: 'solo', accent: '#d946ef', from: '#2e1065', to: '#a21caf', howTo: 'Drag to aim (bounce off the walls), release to shoot. Match 3 or more of a colour to pop them — anything left hanging falls for bonus points.' },
    { key: 'sweetmatch', route: '/sweetmatch', solo: true, title: 'Sweet Match', subtitle: 'Level map · goals · combos', players: '1', category: 'solo', accent: '#ff5fa2', from: '#4a0d3a', to: '#e11d74', howTo: 'Swipe (or tap two) candies to swap. Line up 3+ to clear. 4 in a row makes a Striped candy, an L or T makes a Wrapped blast, a 2×2 square makes a Flutter, 5 makes a Rainbow orb. Swap two specials together for big combos. Finish each level goal before moves run out — spare moves turn into a sweet finale.' },
    { key: 'rummy', route: '/rummy', solo: true, title: 'Rummy', subtitle: '13 cards vs smart bots', players: '2–4', category: 'cards', accent: '#10b981', from: '#022c22', to: '#047857', howTo: 'Make sets and sequences with your 13 cards — at least one pure sequence — then declare. Practice game with play chips, no real money.' },
    { key: 'snake', route: '/snake', solo: true, title: 'Classic Snake', subtitle: 'Eat, grow, don’t bite', players: '1', category: 'retro', accent: '#a3e635', from: '#1a2e05', to: '#4d7c0f', howTo: 'Swipe to steer. Eat food to grow longer and faster — don’t run into yourself.' },
    { key: 'bricksmash', route: '/bricksmash', solo: true, title: 'Brick Smash', subtitle: 'Paddle, ball, boom', players: '1', category: 'retro', accent: '#f472b6', from: '#2e0b2a', to: '#9d174d', howTo: 'Drag the paddle to bounce the ball and smash every brick. Catch power-ups for multi-ball, lasers and more.' },
    { key: 'blockdrop', route: '/blockdrop', solo: true, title: 'Block Drop', subtitle: 'Stack and clear lines', players: '1', category: 'retro', accent: '#22d3ee', from: '#082f49', to: '#0369a1', howTo: 'Rotate and drop the falling pieces to fill complete lines. Clear four at once for a big bonus.' },
    { key: 'paddleduel', route: '/paddleduel', solo: true, title: 'Paddle Duel', subtitle: 'Table tennis vs CPU', players: '1', category: 'retro', accent: '#fbbf24', from: '#1c1917', to: '#78350f', howTo: 'Drag to move your paddle and return the ball. First to 7 points wins.' },
    { key: 'stardefender', route: '/stardefender', solo: true, title: 'Star Defender', subtitle: 'Stop the alien waves', players: '1', category: 'retro', accent: '#818cf8', from: '#0b0b2b', to: '#312e81', howTo: 'Drag your ship and blast the marching aliens before they land. Hide behind shields, hunt the bonus saucer.' },
    { key: 'tile2048', route: '/tile2048', solo: true, title: 'Tile 2048', subtitle: 'Slide and merge', players: '1', category: 'retro', accent: '#fb923c', from: '#2a1608', to: '#c2410c', howTo: 'Swipe to slide all tiles. Equal numbers merge — reach the 2048 tile.' },
    { key: 'dropball', route: '/dropball', solo: true, title: 'Drop Ball', subtitle: 'Fall through the gaps', players: '1', category: 'keypad', accent: '#9bbc0f', from: '#0f1f0b', to: '#306230', howTo: 'Keys 4 and 6 (or hold left/right) roll the ball. Drop through the gaps before the spikes on top catch you.' },
    { key: 'laneracer', route: '/laneracer', solo: true, title: 'Lane Racer', subtitle: 'Dodge the traffic', players: '1', category: 'keypad', accent: '#9bbc0f', from: '#0f1f0b', to: '#306230', howTo: 'Keys 4 and 6 switch lanes, 2 for turbo. Dodge the oncoming cars as the speed climbs.' },
    { key: 'spaceraid', route: '/spaceraid', solo: true, title: 'Space Raid', subtitle: 'Blast through the stars', players: '1', category: 'keypad', accent: '#9bbc0f', from: '#0f1f0b', to: '#306230', howTo: '2/4/6/8 fly the ship, hold 5 to fire. Grab power-ups and take down the bosses.' },
    { key: 'territorywar', route: '/territorywar', title: 'Territory War', subtitle: 'Paint the map', players: '2–8', category: 'arena', accent: '#06b6d4', from: '#083344', to: '#0891b2', howTo: 'Move across the grid to claim tiles in your colour. Most land when time runs out wins.' },
    { key: 'agargame', route: '/agargame', title: 'Blob Arena', subtitle: 'Eat or be eaten', players: '2–10', category: 'arena', accent: '#ec4899', from: '#500724', to: '#db2777', howTo: 'Eat pellets to grow and swallow smaller players. Avoid the bigger ones.' },
    { key: 'battleroyale', route: '/battleroyale', title: 'Battle Royale', subtitle: 'Last one standing', players: '2–10', category: 'arena', accent: '#f97316', from: '#422006', to: '#c2410c', howTo: 'Move, aim and shoot while the zone shrinks. Be the last player alive.' },
    { key: 'bombergrid', route: '/bombergrid', title: 'Bomber Grid', subtitle: 'Drop it and run', players: '2–4', category: 'arena', accent: '#ef4444', from: '#3f0d12', to: '#b91c1c', howTo: 'Place bombs to break walls and trap rivals. Don\'t get caught in your own blast.' },
    { key: 'coredefense', route: '/coredefense', title: 'Core Defense', subtitle: 'Team vs the horde', players: '1–6', category: 'arena', accent: '#818cf8', from: '#1e1b4b', to: '#4f46e5', howTo: 'Work together to shoot down waves of enemies before they reach the core.' },
    { key: 'cararena', route: '/cararena', title: 'Car Arena', subtitle: 'Drift, ram, collect', players: '2–4', category: 'arena', accent: '#facc15', from: '#422006', to: '#ca8a04', howTo: 'Drive with the on-screen controls, grab coins and knock rivals out of the arena.' },
];

export const CATEGORIES = [
    { key: 'all', label: 'All games' },
    { key: 'party', label: 'Party' },
    { key: 'board', label: 'Board' },
    { key: 'arena', label: 'Arena' },
    { key: 'solo', label: 'Solo' },
];

export const gameByKey = (key) => GAMES.find(g => g.key === key);

import { AVATAR_IDS } from './components/Avatar';

// Player avatars are illustrated portraits (old emoji avatars still render via Avatar's fallback).
export const AVATARS = AVATAR_IDS;
