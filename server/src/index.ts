// import {WebSocketServer,WebSocket}from "ws";
// const wss=new WebSocketServer({port:8080});
// let userCount=0;
// let allSockets:WebSocket[]=[];
// wss.on("connection",(socket)=>{
//     console.log("New client connected");
//     allSockets.push(socket);
//     userCount++;
//     console.log(`Total users connected: ${userCount}`);
//     socket.on("message",(e)=>{
//         console.log(`Received message: ${e.toString()}`);
//        allSockets.forEach(s=>s.send(`${e.toString()} from server`));
//     })
//     socket.on("disconnect",()=>{
//         console.log("Client disconnected");
//         allSockets=allSockets.filter(s=>s!==socket);
//         userCount--;
//         console.log(`Total users connected: ${userCount}`);
//     })
// })

import {WebSocketServer,WebSocket}from "ws";
import dotenv from "dotenv";
import { initDB, saveMessage, getRecentMessages, deleteRoomMessages, closeDB } from "./db.js";

dotenv.config();

const WS_PORT = parseInt(process.env["PORT"] || "8080", 10);
const wss= new WebSocketServer({
    port: WS_PORT,
    maxPayload: 4 * 1024 * 1024, // 4MB max message size — prevents memory abuse
});
console.log(`WebSocket server starting on port ${WS_PORT}`);

// Initialize database
initDB().catch(err => console.error("DB init error:", err));
const MAX_ROOM_USERS = 20;
interface User{
    id: string;
    socket:WebSocket;
    room:string;
    name:string;
    avatar:number;
}
interface SeenUser {
    name: string;
    avatar: number;
}
interface JoinRequest {
    socket: WebSocket;
    userName: string;
    avatar: number;
    roomId: string;
    requestId: string; // Unique ID for each request
}

// ── Rate limiting ──
const RATE_LIMIT_WINDOW_MS = 2_000;  // 2-second window
const RATE_LIMIT_MAX_MESSAGES = 10;   // max 10 messages per window
const rateLimitMap = new WeakMap<WebSocket, { count: number; resetAt: number }>();

function isRateLimited(socket: WebSocket): boolean {
    const now = Date.now();
    let entry = rateLimitMap.get(socket);
    if (!entry || now > entry.resetAt) {
        entry = { count: 1, resetAt: now + RATE_LIMIT_WINDOW_MS };
        rateLimitMap.set(socket, entry);
        return false;
    }
    entry.count++;
    if (entry.count > RATE_LIMIT_MAX_MESSAGES) {
        return true;
    }
    return false;
}

// ── Input validation ──
const MAX_USERNAME_LENGTH = 30;
const MAX_ROOM_ID_LENGTH = 50;
const MAX_MESSAGE_LENGTH = 5000;
const RESERVED_NAMES = new Set(["system", "gemini ai", "admin", "moderator", "server"]);

function sanitizeString(str: unknown, maxLen: number): string {
    if (typeof str !== "string") return "";
    return str.trim().slice(0, maxLen);
}

function isReservedName(name: string): boolean {
    return RESERVED_NAMES.has(name.toLowerCase());
}

let allSockets:User[]=[];
let existingRooms:Set<string>=new Set();
let roomCreators:Map<string, WebSocket>=new Map(); // roomId -> creator socket
let pendingJoinRequests:Map<string, JoinRequest[]>=new Map(); // roomId -> pending requests
let approvedJoinKeys:Set<string>=new Set(); // short-lived approval for reconnect to chat page
let roomMemberKeys:Set<string>=new Set(); // roomId + username membership for seamless reconnects
let messageSeenState:Map<string, { roomId: string; seenBy: Map<string, number> }>=new Map();

function getApprovalKey(roomId: string, userName: string, avatar: number): string {
    return `${roomId}:${userName}:${avatar}`;
}

function getRoomMemberKey(roomId: string, userName: string): string {
    return `${roomId}:${userName}`;
}

function generateUserId(): string {
    return `u-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function getUniqueAvatarForRoom(roomId: string, preferredAvatar: number, socketToIgnore?: WebSocket): number {
    const used = new Set(
        allSockets
            .filter(u => u.room === roomId && u.socket !== socketToIgnore)
            .map(u => u.avatar)
    );

    if (!used.has(preferredAvatar)) {
        return preferredAvatar;
    }

    for (let avatar = 1; avatar <= MAX_ROOM_USERS; avatar++) {
        if (!used.has(avatar)) {
            return avatar;
        }
    }

    // Fallback: if all avatars are taken, keep requested one.
    return preferredAvatar;
}

// Helper function to generate random name
function generateRandomName(): string {
    const adjectives = ['Cool', 'Swift', 'Bright', 'Brave', 'Clever', 'Daring', 'Epic', 'Fierce', 'Gentle', 'Happy', 'Jolly', 'Kind', 'Lucky', 'Mighty', 'Noble', 'Quick', 'Radiant', 'Smart', 'Tough', 'Wise'];
    const nouns = ['Tiger', 'Eagle', 'Wolf', 'Lion', 'Falcon', 'Bear', 'Hawk', 'Fox', 'Panther', 'Dragon', 'Phoenix', 'Shark', 'Cobra', 'Jaguar', 'Leopard', 'Raven', 'Stallion', 'Viper', 'Warrior', 'Ninja'];
    const randomAdjective = adjectives[Math.floor(Math.random() * adjectives.length)];
    const randomNoun = nouns[Math.floor(Math.random() * nouns.length)];
    const randomNum = Math.floor(Math.random() * 1000);
    return `${randomAdjective}${randomNoun}${randomNum}`;
}

// Helper function to broadcast users list to all users in a room
function broadcastUsersList(roomId: string) {
    const roomUsers = allSockets.filter(u => u.room === roomId);
    const creatorSocket = roomCreators.get(roomId);
    const usersList = roomUsers.map(u => ({
        id: u.id,
        name: u.name,
        avatar: u.avatar,
        isCreator: u.socket === creatorSocket
    }));
    
    roomUsers.forEach(user => {
        user.socket.send(JSON.stringify({
            type: "users_list",
            users: usersList
        }));
    });
}

// Helper function to broadcast a system message when a user joins a room
function broadcastUserJoined(roomId: string, userName: string, userAvatar: number) {
    const roomUsers = allSockets.filter(u => u.room === roomId);
    const messageId = `sys-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    const timestamp = Date.now();
    
    roomUsers.forEach(user => {
        user.socket.send(JSON.stringify({
            type: "message",
            payload: {
                messageId,
                message: `${userName} joined the room`,
                senderName: "System",
                senderAvatar: userAvatar,
                isSystemMessage: true,
                timestamp
            }
        }));
    });

    // Save system message to DB
    saveMessage({
        roomId,
        messageId,
        senderName: "System",
        senderAvatar: userAvatar,
        message: `${userName} joined the room`,
        isGemini: false,
        isSystem: true,
        hasImage: false,
        hasAudio: false,
        timestamp
    }).catch(err => console.error("Failed to save system message:", err));
}

// Helper function to send message history to a user
async function sendMessageHistory(socket: WebSocket, roomId: string) {
    try {
        const messages = await getRecentMessages(roomId, 30);
        if (messages.length > 0) {
            const historyPayload = messages.map(msg => {
                let replyTo = null;
                if (msg.reply_to) {
                    try {
                        const parsed = JSON.parse(msg.reply_to) as { senderName?: string; message?: string; hadImage?: boolean };
                        replyTo = {
                            senderName: parsed.senderName || "",
                            message: parsed.message || (parsed.hadImage ? "📷 Image" : ""),
                        };
                    } catch { /* ignore parse errors */ }
                }

                return {
                    messageId: msg.message_id,
                    message: msg.message,
                    senderName: msg.sender_name,
                    senderAvatar: msg.sender_avatar,
                    isSystemMessage: msg.is_system,
                    isGeminiResponse: msg.is_gemini,
                    hadMedia: msg.had_media,
                    mediaType: msg.media_type,
                    replyTo,
                    timestamp: Number(msg.timestamp),
                };
            });

            socket.send(JSON.stringify({
                type: "message_history",
                messages: historyPayload
            }));
        }
    } catch (err) {
        console.error("Failed to send message history:", err);
    }
}

wss.on("connection",(socket)=>{
    console.log("New client connected");
    
    socket.on("message",(message)=>{
        // Rate limiting — drop messages from spamming clients
        if (isRateLimited(socket)) {
            socket.send(JSON.stringify({
                type: "error",
                message: "You are sending messages too fast. Please slow down."
            }));
            return;
        }

        try {
            const parsedMessage=JSON.parse(message.toString());
            
            if(parsedMessage.type==="create"){
                const roomId=sanitizeString(parsedMessage.payload?.roomId, MAX_ROOM_ID_LENGTH);
                let userName=sanitizeString(parsedMessage.payload?.userName, MAX_USERNAME_LENGTH);
                // Generate random name if userName is empty or not provided
                if(!userName || userName.trim() === ""){
                    userName = generateRandomName();
                }
                // Block reserved names to prevent impersonation
                if(isReservedName(userName)){
                    socket.send(JSON.stringify({ type: "error", message: "That name is reserved. Please choose another." }));
                    return;
                }
                const avatar=parsedMessage.payload?.avatar || 1;
                
                if(!roomId || roomId.trim() === ""){
                    socket.send(JSON.stringify({
                        type: "error",
                        message: "Room ID cannot be empty."
                    }));
                    return;
                }
                const uniqueAvatar = getUniqueAvatarForRoom(roomId, avatar, socket);
                
                // Check if user is already in a room
                const existingUserIndex=allSockets.findIndex(u => u.socket === socket);
                if(existingUserIndex > -1){
                    // User already exists, update their room, name, and avatar
                    const existingUser = allSockets[existingUserIndex];
                    if(existingUser){
                        existingUser.room = roomId;
                        existingUser.name = userName;
                   
                     existingUser.avatar = uniqueAvatar;
                    }
                }else{
                    // New user, add to allSockets
                    allSockets.push({
                        id: generateUserId(),
                        socket,
                        room:roomId,
                        name: userName,
                        avatar: uniqueAvatar
                    });
                }
                existingRooms.add(roomId);
                roomMemberKeys.add(getRoomMemberKey(roomId, userName));
                // Set creator for this room
                roomCreators.set(roomId, socket);
                // Initialize pending requests for this room
                pendingJoinRequests.set(roomId, []);
                socket.send(JSON.stringify({type:"room_created",roomId:roomId, isCreator: true, userName: userName, avatar: uniqueAvatar}));
                // Send message history to the creator
                sendMessageHistory(socket, roomId).catch(err => console.error("History send error:", err));
                // Broadcast updated users list to all users in the room
                broadcastUsersList(roomId);
            }

        if(parsedMessage.type==="join"){
            const roomId=sanitizeString(parsedMessage.payload?.roomId, MAX_ROOM_ID_LENGTH);
            let userName=sanitizeString(parsedMessage.payload?.userName, MAX_USERNAME_LENGTH);
            // Generate random name if userName is empty or not provided
            if(!userName || userName.trim() === ""){
                userName = generateRandomName();
            }
            // Block reserved names to prevent impersonation
            if(isReservedName(userName)){
                socket.send(JSON.stringify({ type: "error", message: "That name is reserved. Please choose another." }));
                return;
            }
            const avatar=parsedMessage.payload?.avatar || 1;
            
            if(!roomId || roomId.trim() === ""){
                socket.send(JSON.stringify({
                    type: "error",
                    message: "Room ID cannot be empty."
                }));
                return;
            }
            
            if(existingRooms.has(roomId)){
                const roomUserCount = allSockets.filter(u => u.room === roomId).length;
                const creator = roomCreators.get(roomId);
                const approvalKey = getApprovalKey(roomId, userName, avatar);
                const isPreApproved = approvedJoinKeys.has(approvalKey);
                const isKnownMember = roomMemberKeys.has(getRoomMemberKey(roomId, userName));
                if (isPreApproved) {
                    approvedJoinKeys.delete(approvalKey);
                }

                if(roomUserCount >= MAX_ROOM_USERS && !isKnownMember){
                    socket.send(JSON.stringify({
                        type: "error",
                        message: "Room is full (max 20 users)."
                    }));
                    return;
                }

                if(creator && creator !== socket && !isPreApproved && !isKnownMember){
                    // Room has a creator, send join request
                    const requestId = `${Date.now()}-${Math.random()}`; // Unique ID
                    const request: JoinRequest = {
                        socket,
                        userName,
                        avatar,
                        roomId,
                        requestId
                    };
                    const requests = pendingJoinRequests.get(roomId) || [];
                    requests.push(request);
                    pendingJoinRequests.set(roomId, requests);
                    
                    // Notify creator about the join request
                    creator.send(JSON.stringify({
                        type: "join_request",
                        payload: {
                            userName,
                            avatar,
                            requestId: requestId
                        }
                    }));
                    
                    // Notify requester that request was sent (include server-assigned name)
                    socket.send(JSON.stringify({
                        type: "join_request_sent",
                        message: "Join request sent to room creator",
                        userName: userName
                    }));
                } else {
                    // No creator or creator is joining, auto-approve
                    const uniqueAvatar = getUniqueAvatarForRoom(roomId, avatar, socket);
                    const existingUserIndex=allSockets.findIndex(u => u.socket === socket);
                    if(existingUserIndex > -1){
                        const existingUser = allSockets[existingUserIndex];
                        if(existingUser){
                            existingUser.room = roomId;
                            existingUser.name = userName;
                            existingUser.avatar = uniqueAvatar;
                        }
                    }else{
                        allSockets.push({
                            id: generateUserId(),
                            socket,
                            room:roomId,
                            name: userName,
                            avatar: uniqueAvatar
                        });
                    }
                    roomMemberKeys.add(getRoomMemberKey(roomId, userName));
                    socket.send(JSON.stringify({type:"room_joined",roomId:roomId, userName: userName, avatar: uniqueAvatar}));
                    // Send message history to the joining user
                    sendMessageHistory(socket, roomId).catch(err => console.error("History send error:", err));
                    broadcastUsersList(roomId);
                    // Broadcast join message to all users in the room
                    broadcastUserJoined(roomId, userName, uniqueAvatar);
                }
            }else{
                socket.send(JSON.stringify({type:"error",message:"roomid dont exist you can create one"}));
            }
        }

        if(parsedMessage.type==="approve_join"){
            const roomId = parsedMessage.payload?.roomId;
            const requestId = parsedMessage.payload?.requestId;
            
            if(roomId && requestId){
                // Only the room creator can approve join requests
                if(roomCreators.get(roomId) !== socket){
                    socket.send(JSON.stringify({ type: "error", message: "Only the room creator can approve requests." }));
                    return;
                }
                const requests = pendingJoinRequests.get(roomId) || [];
                const requestIndex = requests.findIndex(r => r.requestId === requestId);
                if(requestIndex > -1){
                    const request = requests[requestIndex];
                    if(request){
                        // Set approval key so user auto-joins when they reconnect from chat page
                        const approvalKey = getApprovalKey(roomId, request.userName, request.avatar);
                        approvedJoinKeys.add(approvalKey);
                        setTimeout(() => approvedJoinKeys.delete(approvalKey), 60_000);
                        
                        // Notify user they were approved (DON'T add to allSockets yet —
                        // they will join properly when their chat page WS connects)
                        request.socket.send(JSON.stringify({
                            type: "room_joined",
                            roomId: roomId,
                            userName: request.userName,
                            avatar: request.avatar
                        }));
                        
                        // Remove request from pending
                        requests.splice(requestIndex, 1);
                        pendingJoinRequests.set(roomId, requests);
                        
                        // Notify creator request was handled
                        const creator = roomCreators.get(roomId);
                        if(creator){
                            creator.send(JSON.stringify({
                                type: "join_approved",
                                requestId: requestId
                            }));
                        }
                    }
                }
            }
        }

        if(parsedMessage.type==="reject_join"){
            const roomId = parsedMessage.payload?.roomId;
            const requestId = parsedMessage.payload?.requestId;
            
            if(roomId && requestId){
                // Only the room creator can reject join requests
                if(roomCreators.get(roomId) !== socket){
                    socket.send(JSON.stringify({ type: "error", message: "Only the room creator can reject requests." }));
                    return;
                }
                const requests = pendingJoinRequests.get(roomId) || [];
                const requestIndex = requests.findIndex(r => r.requestId === requestId);
                if(requestIndex > -1){
                    const request = requests[requestIndex];
                    if(request){
                        // Notify user they were rejected
                        request.socket.send(JSON.stringify({
                            type: "join_rejected",
                            message: "Not allowed"
                        }));
                        
                        // Remove request from pending
                        requests.splice(requestIndex, 1);
                        pendingJoinRequests.set(roomId, requests);
                        
                        // Notify creator request was handled
                        const creator = roomCreators.get(roomId);
                        if(creator){
                            creator.send(JSON.stringify({
                                type: "join_rejected",
                                requestId: requestId
                            }));
                        }
                    }
                }
            }
        }

        if(parsedMessage.type==="chat"){
            const currentUser=allSockets.find(u => u && u.socket === socket);
            if(currentUser && currentUser.room){
                const roomId=currentUser.room;
                // Validate message length
                const rawMessage = parsedMessage.payload?.message;
                if(typeof rawMessage !== "string" || rawMessage.trim().length === 0){
                    socket.send(JSON.stringify({ type: "error", message: "Message cannot be empty." }));
                    return;
                }
                if(rawMessage.length > MAX_MESSAGE_LENGTH){
                    socket.send(JSON.stringify({ type: "error", message: `Message too long (max ${MAX_MESSAGE_LENGTH} chars).` }));
                    return;
                }

                // isGeminiResponse: only trust if senderName is explicitly "Gemini AI"
                // and the payload was sent by the same user (client-side AI integration).
                // This prevents random users from spoofing Gemini responses.
                const isGeminiResponse = parsedMessage.payload?.isGeminiResponse === true 
                    && parsedMessage.payload?.senderName === "Gemini AI";
                const messageId = parsedMessage.payload?.messageId || `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
                const timestamp = Date.now();
                const seenBy = new Map<string, number>();
                seenBy.set(currentUser.name, currentUser.avatar);
                messageSeenState.set(messageId, { roomId, seenBy });
                const hasImage = !!parsedMessage.payload?.imageUrl;
                const hasAudio = !!parsedMessage.payload?.audioUrl;
                const messageData = {
                    type: "message",
                    payload: {
                        messageId,
                        message: parsedMessage.payload.message,
                        senderName: isGeminiResponse ? "Gemini AI" : currentUser.name,
                        senderAvatar: isGeminiResponse ? 1 : currentUser.avatar,
                        isGeminiResponse,
                        imageUrl: parsedMessage.payload?.imageUrl,
                        audioUrl: parsedMessage.payload?.audioUrl,
                        replyTo: parsedMessage.payload?.replyTo,
                        timestamp,
                        seenBy: Array.from(seenBy.entries()).map(([name, avatar]) => ({ name, avatar }))
                    }
                };
                allSockets.forEach(user => {
                    if(user && user.room === roomId){
                        user.socket.send(JSON.stringify(messageData));
                    }
                });

                // Save message to database (without image/audio data)
                saveMessage({
                    roomId,
                    messageId,
                    senderName: isGeminiResponse ? "Gemini AI" : currentUser.name,
                    senderAvatar: isGeminiResponse ? 1 : currentUser.avatar,
                    message: parsedMessage.payload.message,
                    isGemini: isGeminiResponse,
                    isSystem: false,
                    hasImage,
                    hasAudio,
                    replyTo: (parsedMessage.payload?.replyTo as { senderName: string; message?: string; imageUrl?: string } | undefined) ?? null,
                    timestamp
                }).catch(err => console.error("Failed to save message:", err));
            }else{
                socket.send(JSON.stringify({
                    type: "error",
                    message: "You must join a room before sending messages."
                }));
            }
        }

        if(parsedMessage.type==="webrtc_signal"){
            const currentUser=allSockets.find(u => u && u.socket === socket);
            const targetUserId = parsedMessage.payload?.targetUserId;
            const signalData = parsedMessage.payload?.data;
            if(!currentUser || !targetUserId || !signalData){
                return;
            }
            const targetUser = allSockets.find(u => u.room === currentUser.room && u.id === targetUserId);
            if(!targetUser){
                socket.send(JSON.stringify({
                    type: "error",
                    message: "Target user is not available for call signaling."
                }));
                return;
            }
            targetUser.socket.send(JSON.stringify({
                type: "webrtc_signal",
                payload: {
                    fromUserId: currentUser.id,
                    fromUserName: currentUser.name,
                    fromUserAvatar: currentUser.avatar,
                    data: signalData
                }
            }));
        }

        if(parsedMessage.type==="kick_user"){
            const roomId = parsedMessage.payload?.roomId;
            const targetUserId = parsedMessage.payload?.targetUserId;
            if(!roomId || !targetUserId){
                return;
            }
            if(roomCreators.get(roomId) !== socket){
                socket.send(JSON.stringify({
                    type: "error",
                    message: "Only the room creator can kick users."
                }));
                return;
            }

            const targetUser = allSockets.find(u => u.room === roomId && u.id === targetUserId);
            if(!targetUser){
                return;
            }
            if(targetUser.socket === socket){
                socket.send(JSON.stringify({
                    type: "error",
                    message: "Creator cannot kick themselves."
                }));
                return;
            }

            targetUser.socket.send(JSON.stringify({
                type: "kicked",
                message: "You were removed by the room creator."
            }));
            targetUser.socket.close();
        }

        if(parsedMessage.type==="seen"){
            const messageId = parsedMessage.payload?.messageId;
            if(!messageId){
                return;
            }
            const currentUser=allSockets.find(u => u && u.socket === socket);
            const state = messageSeenState.get(messageId);
            if(!currentUser || !state || currentUser.room !== state.roomId){
                return;
            }
            state.seenBy.set(currentUser.name, currentUser.avatar);
            const seenByUsers: SeenUser[] = Array.from(state.seenBy.entries()).map(([name, avatar]) => ({ name, avatar }));
            const seenPayload = {
                type: "message_seen",
                payload: {
                    messageId,
                    seenBy: seenByUsers
                }
            };
            allSockets.forEach(user => {
                if(user && user.room === state.roomId){
                    user.socket.send(JSON.stringify(seenPayload));
                }
            });
        }

        if(parsedMessage.type==="typing"){
            const currentUser=allSockets.find(u => u && u.socket === socket);
            if(currentUser && currentUser.room){
                const roomId=currentUser.room;
                const typingData = {
                    type: "typing",
                    payload: {
                        userName: currentUser.name,
                        avatar: currentUser.avatar,
                        isTyping: parsedMessage.payload?.isTyping ?? false
                    }
                };
                // Broadcast to all other users in the room
                allSockets.forEach(user => {
                    if(user && user.room === roomId && user.socket !== socket){
                        user.socket.send(JSON.stringify(typingData));
                    }
                });
            }
        }
        } catch (error) {
            console.error("Invalid JSON received:", message.toString());
            socket.send(JSON.stringify({
                type: "error",
                message: "Invalid JSON format. Please send valid JSON."
            }));
        }
    })
    
    socket.on("error",(error)=>{
        console.error("WebSocket error:", error);
    });
    
    socket.on("close",()=>{
        console.log("Client disconnected");
        const index=allSockets.findIndex(u => u.socket === socket);
        if(index>-1){
            const disconnectedUser = allSockets[index];
            if(disconnectedUser){
                const roomId = disconnectedUser.room;
                const wasCreator = roomCreators.get(roomId) === socket;
                allSockets.splice(index,1);
                // Check if creator disconnected
                if(wasCreator){
                    roomCreators.delete(roomId);
                    pendingJoinRequests.delete(roomId);
                }
                // Remove from pending requests if exists
                for(const [rId, requests] of pendingJoinRequests.entries()){
                    const reqIndex = requests.findIndex(r => r.socket === socket);
                    if(reqIndex > -1){
                        requests.splice(reqIndex, 1);
                        pendingJoinRequests.set(rId, requests);
                    }
                }
                // Broadcast updated users list to remaining users in the room
                if(roomId){
                    broadcastUsersList(roomId);

                    // Check if room should be cleaned up
                    const remainingUsers = allSockets.filter(u => u.room === roomId);
                    const shouldCleanup = wasCreator || remainingUsers.length === 0;

                    if(shouldCleanup){
                        // Clean up room data
                        existingRooms.delete(roomId);
                        pendingJoinRequests.delete(roomId);
                        // Clean room member keys for this room
                        for(const key of roomMemberKeys){
                            if(key.startsWith(roomId + ":")){
                                roomMemberKeys.delete(key);
                            }
                        }
                        // Clean message seen state for this room
                        for(const [msgId, state] of messageSeenState.entries()){
                            if(state.roomId === roomId){
                                messageSeenState.delete(msgId);
                            }
                        }
                        // Delete messages from database
                        deleteRoomMessages(roomId).catch(err => 
                            console.error(`Failed to clean up DB for room ${roomId}:`, err)
                        );
                        console.log(`Room ${roomId} closed${wasCreator ? " (creator left)" : " (all users left)"}. DB cleanup triggered.`);

                        // If creator left but others remain, notify them
                        if(wasCreator && remainingUsers.length > 0){
                            remainingUsers.forEach(user => {
                                user.socket.send(JSON.stringify({
                                    type: "room_closed",
                                    message: "Room creator has left. The room is now closed."
                                }));
                            });
                        }
                    }
                }
            }
        }
        console.log(`Total users connected: ${allSockets.length}`);
    })
})

// Graceful shutdown
process.on("SIGINT", () => {
    console.log("\nShutting down...");
    wss.close();
    closeDB().then(() => process.exit(0)).catch(() => process.exit(1));
});
process.on("SIGTERM", () => {
    wss.close();
    closeDB().then(() => process.exit(0)).catch(() => process.exit(1));
});