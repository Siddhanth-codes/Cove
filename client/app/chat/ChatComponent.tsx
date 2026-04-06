'use client'

import { SendIcon } from '@/icons/send'
import { MicIcon } from '@/icons/mic'
import { CallIcon } from '@/icons/call'
import { VideoIcon } from '@/icons/video'
import { PlusIcon } from '@/icons/plus'
import { CopyIcon } from '@/icons/copy'
import { TeamIcon } from '@/icons/team'
import { LetInIcon } from '@/icons/letin'
import ChatBackground from '@/components/ChatBackground'
import ContactPalette from '@/components/ContactPalette'
import Logo from '@/components/Logo'
import { useState, useEffect, useRef } from 'react'
import { useSearchParams, useRouter } from 'next/navigation'

export default function ChatComponent() {
  // Gemini API key should be set by the user via the modal or via env var — NEVER hardcoded
  const DEFAULT_GEMINI_API_KEY = process.env.NEXT_PUBLIC_GEMINI_API_KEY || '';
  type SeenUser = { name: string; avatar: number };
  type TypingUser = { name: string; avatar: number };
  const searchParams = useSearchParams();
  const roomId = searchParams.get('roomId') || '';
  const action = searchParams.get('action') || 'create';
  const avatarParam = searchParams.get('avatar');
  const selectedAvatar = (() => {
    if (avatarParam) {
      const num = parseInt(avatarParam);
      if (!isNaN(num)) {
        if (typeof window !== 'undefined') {
          localStorage.setItem('selectedAvatar', num.toString());
        }
        return num;
      }
    }
    if (typeof window !== 'undefined') {
      const saved = localStorage.getItem('selectedAvatar');
      if (saved) {
        return parseInt(saved);
      }
      localStorage.setItem('selectedAvatar', '1');
    }
    return 1;
  })();
  const [messages, setMessages] = useState<Array<{
    id?: string;
    message: string;
    senderName: string;
    senderAvatar: number;
    isSystemMessage?: boolean;
    isGeminiResponse?: boolean;
    imageUrl?: string;
    audioUrl?: string;
    replyTo?: { senderName: string; message?: string; imageUrl?: string };
    timestamp?: number;
    seenBy?: SeenUser[];
    isHistory?: boolean;
    hadMedia?: boolean;
    mediaType?: string;
  }>>([]);
  const [error, setError] = useState<string>('');
  const [isConnecting, setIsConnecting] = useState(false);
  const [isReconnecting, setIsReconnecting] = useState(false);
  const [isGeminiLoading, setIsGeminiLoading] = useState(false);
  const [showApiKeyModal, setShowApiKeyModal] = useState(false);
  const [apiKeyInput, setApiKeyInput] = useState('');
  const [pendingGeminiPrompt, setPendingGeminiPrompt] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [showUsersBox, setShowUsersBox] = useState(false);
  const [imageStatus, setImageStatus] = useState<Record<string, 'loading' | 'loaded' | 'error'>>({});
  const [users, setUsers] = useState<Array<{ id: string; name: string; avatar: number; isCreator?: boolean }>>([]);
  const [isCreator, setIsCreator] = useState(false);
  const [joinRequests, setJoinRequests] = useState<Array<{ userName: string; avatar: number; requestId: string }>>([]);
  const [showJoinRequestsBox, setShowJoinRequestsBox] = useState(false);
  const [isDarkTheme, setIsDarkTheme] = useState<boolean>(() => {
    if (typeof window === 'undefined') return true;
    const saved = localStorage.getItem('theme');
    return saved ? saved === 'dark' : true;
  });
  const [typingUsers, setTypingUsers] = useState<TypingUser[]>([]);
  const [selectedReply, setSelectedReply] = useState<{ id?: string; senderName: string; message?: string; imageUrl?: string } | null>(null);
  const [isRecording, setIsRecording] = useState(false);
  const [isCallActive, setIsCallActive] = useState(false);
  const [isVideoCall, setIsVideoCall] = useState(false);
  const [incomingCall, setIncomingCall] = useState<{
    fromUserId: string;
    fromUserName: string;
    fromUserAvatar: number;
    withVideo: boolean;
  } | null>(null);
  const [incomingOffer, setIncomingOffer] = useState<RTCSessionDescriptionInit | null>(null);
  const messageRef = useRef<HTMLInputElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const typingTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const connectionTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const reconnectTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const reconnectAttemptRef = useRef(0);
  const hasConnectedRef = useRef(false);
  const isTypingRef = useRef(false);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const recordedChunksRef = useRef<Blob[]>([]);
  const localStreamRef = useRef<MediaStream | null>(null);
  const remoteStreamRef = useRef<MediaStream | null>(null);
  const peerRef = useRef<RTCPeerConnection | null>(null);
  const activeCallPeerIdRef = useRef<string | null>(null);
  const localVideoRef = useRef<HTMLVideoElement>(null);
  const remoteVideoRef = useRef<HTMLVideoElement>(null);
  const remoteAudioRef = useRef<HTMLAudioElement>(null);
  const pendingIceCandidatesRef = useRef<RTCIceCandidateInit[]>([]);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const router = useRouter();

  const userNameParam = searchParams.get('userName');
  const currentUserName = userNameParam || (typeof window !== 'undefined' ? localStorage.getItem('userName') : null) || '';
  const [currentUserAvatar, setCurrentUserAvatar] = useState(selectedAvatar);

  // No client-side API key handling; all Gemini calls are proxied via /api/gemini

  // Auto-scroll to bottom on new messages
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, typingUsers, isGeminiLoading]);

  const formatMessageTime = (timestamp?: number): string => {
    if (!timestamp) return '';
    return new Date(timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  };

  const sendSeenStatus = (messageId?: string) => {
    if (!messageId || !wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) return;
    wsRef.current.send(JSON.stringify({
      type: "seen",
      payload: { messageId }
    }));
  };

  const cleanupCallResources = () => {
    if (peerRef.current) {
      peerRef.current.onicecandidate = null;
      peerRef.current.ontrack = null;
      peerRef.current.close();
      peerRef.current = null;
    }
    if (localStreamRef.current) {
      localStreamRef.current.getTracks().forEach(track => track.stop());
      localStreamRef.current = null;
    }
    if (remoteStreamRef.current) {
      remoteStreamRef.current.getTracks().forEach(track => track.stop());
      remoteStreamRef.current = null;
    }
    if (localVideoRef.current) {
      localVideoRef.current.srcObject = null;
    }
    if (remoteVideoRef.current) {
      remoteVideoRef.current.srcObject = null;
    }
    if (remoteAudioRef.current) {
      remoteAudioRef.current.srcObject = null;
    }
    activeCallPeerIdRef.current = null;
    pendingIceCandidatesRef.current = [];
    setIsCallActive(false);
    setIsVideoCall(false);
    setIncomingCall(null);
    setIncomingOffer(null);
  };

  const sendWebRTCSignal = (targetUserId: string, data: unknown) => {
    if (!wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) return;
    wsRef.current.send(JSON.stringify({
      type: "webrtc_signal",
      payload: {
        targetUserId,
        data
      }
    }));
  };

  const createPeerConnection = (targetUserId: string) => {
    const pc = new RTCPeerConnection({
      iceServers: [{ urls: 'stun:stun.l.google.com:19302' }]
    });
    peerRef.current = pc;
    activeCallPeerIdRef.current = targetUserId;

    if (localStreamRef.current) {
      localStreamRef.current.getTracks().forEach(track => {
        pc.addTrack(track, localStreamRef.current!);
      });
    }

    pc.onicecandidate = (event) => {
      if (event.candidate && activeCallPeerIdRef.current) {
        sendWebRTCSignal(activeCallPeerIdRef.current, {
          type: 'ice-candidate',
          candidate: event.candidate
        });
      }
    };

    pc.ontrack = (event) => {
      const stream = event.streams[0];
      remoteStreamRef.current = stream;
      // Attach immediately if refs are available
      if (remoteVideoRef.current) {
        remoteVideoRef.current.srcObject = stream;
      }
      if (remoteAudioRef.current) {
        remoteAudioRef.current.srcObject = stream;
      }
      // Also retry after a short delay — React may not have rendered the
      // video elements yet when the track arrives (they depend on isCallActive state)
      setTimeout(() => {
        if (remoteVideoRef.current && remoteVideoRef.current.srcObject !== stream) {
          remoteVideoRef.current.srcObject = stream;
        }
        if (remoteAudioRef.current && remoteAudioRef.current.srcObject !== stream) {
          remoteAudioRef.current.srcObject = stream;
        }
      }, 200);
    };

    return pc;
  };

  const toggleTheme = () => {
    const newTheme = !isDarkTheme;
    setIsDarkTheme(newTheme);
    localStorage.setItem('theme', newTheme ? 'dark' : 'light');
  };

  const handleCopyRoomId = async () => {
    try {
      await navigator.clipboard.writeText(roomId);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch (err) {
      console.error('Failed to copy:', err);
    }
  };

  const handleApiKeySubmit = async () => {
    if (apiKeyInput.trim()) {
      localStorage.setItem('gemini_api_key', apiKeyInput.trim());
      setShowApiKeyModal(false);
      setApiKeyInput('');
      
      if (pendingGeminiPrompt) {
        const prompt = pendingGeminiPrompt;
        setPendingGeminiPrompt(null);
        setIsGeminiLoading(true);
        
        try {
          const geminiResponse = await callGeminiAPI(prompt);
          if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
            wsRef.current.send(JSON.stringify({
              type: "chat",
              payload: {
                message: geminiResponse.text || 'No response',
                senderName: 'Gemini AI',
                senderAvatar: 1,
                isGeminiResponse: true,
                imageUrl: geminiResponse.imageUrl,
                messageId: `gem-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
              }
            }));
          } else {
            setMessages(prev => [...prev, {
              message: geminiResponse.text || 'No response',
              senderName: 'Gemini AI',
              senderAvatar: 1,
              isSystemMessage: false,
              isGeminiResponse: true,
              imageUrl: geminiResponse.imageUrl
            }]);
          }
        } catch (err: unknown) {
          const errMsg = err instanceof Error ? err.message : 'Failed to get response from Gemini';
          setError(errMsg);
          setMessages(prev => [...prev, {
            message: `Error: ${errMsg}`,
            senderName: 'Gemini AI',
            senderAvatar: 1,
            isSystemMessage: false,
            isGeminiResponse: true
          }]);
        } finally {
          setIsGeminiLoading(false);
        }
      }
    }
  };

  // Gemini API integration
  const callGeminiAPI = async (prompt: string): Promise<{ text?: string; imageUrl?: string }> => {
    const lowerPrompt = prompt.toLowerCase();
    const isImageRequest = lowerPrompt.includes('create a picture') || 
                          lowerPrompt.includes('create a image') ||
                          lowerPrompt.includes('create picture') ||
                          lowerPrompt.includes('generate image') ||
                          lowerPrompt.includes('generate a image') ||
                          lowerPrompt.includes('generate picture') ||
                          lowerPrompt.includes('draw') ||
                          lowerPrompt.includes('make a picture') ||
                          lowerPrompt.includes('make a image') ||
                          lowerPrompt.includes('make image') ||
                          /create\s+(\w+\s+)*image/i.test(prompt) ||
                          /generate\s+(\w+\s+)*picture/i.test(prompt) ||
                          /make\s+(\w+\s+)*picture/i.test(prompt) ||
                          /create\s+(\w+\s+)*picture/i.test(prompt) ||
                          /create\s+(\w+\s+)*photo/i.test(prompt) ||
                          lowerPrompt.includes('image of') ||
                          lowerPrompt.includes('picture of') ||
                          lowerPrompt.includes('photo of');

    const generateImageViaWorker = async (rawPrompt: string): Promise<string> => {
      const cleanPrompt = rawPrompt
        .replace(/@gem[:\s]*/i, "")
        .replace(/create\s+(an?\s+)?image\s+(of\s+)?/i, "")
        .replace(/generate\s+(an?\s+)?image\s+(of\s+)?/i, "")
        .trim();

      const workerUrl =
        process.env.NEXT_PUBLIC_IMAGE_WORKER_URL ||
        localStorage.getItem('image_worker_url') ||
        '';
      const workerApiKey =
        process.env.NEXT_PUBLIC_IMAGE_WORKER_API_KEY ||
        localStorage.getItem('image_worker_api_key') ||
        '';

      if (!workerUrl || !workerApiKey) {
        throw new Error('IMAGE_WORKER_NOT_CONFIGURED');
      }

      const response = await fetch(workerUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${workerApiKey}`
        },
        body: JSON.stringify({ prompt: cleanPrompt || rawPrompt })
      });

      if (!response.ok) {
        throw new Error('Image generation failed');
      }

      const blob = await response.blob();
      const imageDataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '');
        reader.onerror = () => reject(new Error('Failed to read generated image'));
        reader.readAsDataURL(blob);
      });

      if (!imageDataUrl) {
        throw new Error('Failed to generate image');
      }

      return imageDataUrl;
    };

    if (isImageRequest) {
      try {
        const imageUrl = await generateImageViaWorker(prompt);
        return { text: 'Here is your generated image:', imageUrl };
      } catch { /* Worker not configured or failed, continue */ }

      const cleanPrompt = prompt
        .replace(/@gem[:\s]*/i, "")
        .replace(/create\s+(an?\s+)?image\s+(of\s+)?/i, "")
        .replace(/generate\s+(an?\s+)?image\s+(of\s+)?/i, "")
        .trim();
      const seed = Math.floor(Math.random() * 99999);
      const pollinationsUrl = `https://enter.pollinations.ai/prompt/${encodeURIComponent(cleanPrompt || prompt)}?model=flux&seed=${seed}&width=512&height=512&nologo=true`;
      return { text: 'Here is your generated image:', imageUrl: pollinationsUrl };
    }

    // No API key required on client; server route uses process.env.GEMINI_API_KEY

    const isQuotaError = (message: string) =>
      /quota exceeded|rate limit|resource_exhausted|free_tier/i.test(message);

    const isModelAvailabilityError = (message: string) =>
      /not found|not supported|not available|unsupported/i.test(message);

    const buildFriendlyQuotaMessage = (rawMessage: string) =>
      `Gemini quota exceeded for this API key/project. Please retry later or switch to another key/project with available quota.\n` +
      `Details: ${rawMessage}\n` +
      `Docs: https://ai.google.dev/gemini-api/docs/rate-limits`;

    const imageModels = [
      'gemini-3.1-flash-image-preview',
      'gemini-2.0-flash-exp-image-generation'
    ];

    const textModels = [
      'gemini-2.5-flash',
      'gemini-2.0-flash',
      'gemini-1.5-flash'
    ];

    const discoverImageModels = async (): Promise<string[]> => {
      // Keep it simple and avoid external discovery from the client.
      // The server will validate availability per request.
      return imageModels;
    };

    const modelsToTry = isImageRequest ? await discoverImageModels() : textModels;
    let lastError = isImageRequest ? 'Failed to generate image' : 'Failed to get response from Gemini';
    const attemptedModels: string[] = [];
    let lastQuotaError = '';

    const structuredTextPrompt = `You are a helpful chat assistant inside a realtime chat app.
Always return structured output in this exact style:

Direct Answer:
- One clear sentence.

Structured Points:
- Use bullet points for normal topics.
- Use numbered points for ordered topics (steps, layers, phases, rankings, lists like "7 layers").
- Keep points short, clear, and practical.

Rules:
- Never return a single-line-only answer.
- No long paragraphs.
- Use simple language.
- If user asks "teach/explain", include enough detail to be useful.
- If the topic has N parts (example: 7 layers), include all N parts with numbering and one-line explanation each.
- For simple greeting requests (example: "say hi to Hey1"), return only the final greeting line and nothing else.

User message:
${prompt}`;

    for (const modelName of modelsToTry) {
      attemptedModels.push(modelName);
      const response = await fetch('/api/gemini', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          model: modelName,
          prompt: isImageRequest ? prompt : structuredTextPrompt,
          isImageRequest
        })
      });

      if (!response.ok) {
        const errorData = await response.json().catch(() => ({})) as { error?: { message?: string } | string };
        const serverMessage = typeof errorData.error === 'string' ? errorData.error : errorData.error?.message;
        const errorMessage = serverMessage || `Gemini request failed (${modelName})`;

        if (isQuotaError(errorMessage)) {
          if (isImageRequest) {
            lastQuotaError = errorMessage;
            lastError = errorMessage;
            continue;
          }
          throw new Error(buildFriendlyQuotaMessage(errorMessage));
        }

        if (isModelAvailabilityError(errorMessage)) {
          lastError = errorMessage;
          continue;
        }

        lastError = errorMessage;
        continue;
      }

      const data = await response.json() as {
        candidates?: Array<{
          content?: {
            parts?: Array<{ text?: string; inlineData?: { data: string; mimeType?: string } }>
          }
        }>
      };
      const parts = data.candidates?.[0]?.content?.parts || [];

      if (isImageRequest) {
        let textResponse = '';
        let imageUrl: string | undefined;

        for (const part of parts) {
          if (part.text) {
            textResponse += part.text;
          }
          if (part.inlineData?.data) {
            const mimeType = part.inlineData.mimeType || 'image/png';
            imageUrl = `data:${mimeType};base64,${part.inlineData.data}`;
          }
        }

        if (imageUrl || textResponse) {
          return {
            text: textResponse || 'Here is your generated image:',
            imageUrl
          };
        }
      } else {
        const geminiResponse = parts.find((part) => part.text)?.text || 'No response from Gemini';
        return { text: geminiResponse };
      }
    }
    if (isImageRequest && lastQuotaError) {
      return {
        text:
          'Image generation is currently unavailable for this API key/project. ' +
          'I can still help with text responses. Please try again later or switch API key for image support.'
      };
    }

    if (isImageRequest && isModelAvailabilityError(lastError)) {
      return {
        text:
          'Image generation is not enabled for this API key/project right now. ' +
          'Text generation is available, so you can continue chatting.'
      };
    }

    throw new Error(lastError);
  };

  const handleSendMessage = async () => {
    const message = messageRef.current?.value?.trim();
    if (!message) return;

    const geminiMatch = message.match(/^@Gem[,:;]?\s*(.+)/i);
    
    if (geminiMatch) {
      const geminiPrompt = geminiMatch[1].trim();
      
      if (!geminiPrompt) {
        setError('Please provide a question or request after @Gem');
        return;
      }

      messageRef.current!.value = '';
      setIsGeminiLoading(true);
      setError('');

      // Broadcast the user's @Gem question to everyone (not just local)
      if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
        wsRef.current.send(JSON.stringify({
          type: "chat",
          payload: {
            message: `@Gem: ${geminiPrompt}`,
            messageId: `msg-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
          }
        }));
      } else {
        // Fallback: add locally if socket is down
        setMessages(prev => [...prev, {
          message: `@Gem: ${geminiPrompt}`,
          senderName: currentUserName,
          senderAvatar: currentUserAvatar,
          isSystemMessage: false
        }]);
      }

      try {
        const simpleGreetingMatch = geminiPrompt.match(/^say\s+(?:hi|hello)\s+to\s+(.+)$/i);
        const geminiResponse = simpleGreetingMatch
          ? { text: `Hello, ${simpleGreetingMatch[1].trim()}!` }
          : await callGeminiAPI(geminiPrompt);

        if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
          wsRef.current.send(JSON.stringify({
            type: "chat",
            payload: {
              message: geminiResponse.text || 'No response',
              senderName: 'Gemini AI',
              senderAvatar: 1,
              isGeminiResponse: true,
              imageUrl: geminiResponse.imageUrl,
              messageId: `gem-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
            }
          }));
        } else {
          setMessages(prev => [...prev, {
            message: geminiResponse.text || 'No response',
            senderName: 'Gemini AI',
            senderAvatar: 1,
            isSystemMessage: false,
            isGeminiResponse: true,
            imageUrl: geminiResponse.imageUrl
          }]);
        }
      } catch (err: unknown) {
        const errMsg = err instanceof Error ? err.message : 'Failed to get response from Gemini';
        if (errMsg !== 'API_KEY_REQUIRED') {
          setError(errMsg);
          setMessages(prev => [...prev, {
            message: `Error: ${errMsg}`,
            senderName: 'Gemini AI',
            senderAvatar: 1,
            isSystemMessage: false,
            isGeminiResponse: true
          }]);
        }
      } finally {
        if (!showApiKeyModal) {
          setIsGeminiLoading(false);
        }
      }
    } else {
      if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
        if (typingTimeoutRef.current) {
          clearTimeout(typingTimeoutRef.current);
          typingTimeoutRef.current = null;
        }
        if (isTypingRef.current) {
          sendTypingStatus(false);
        }
        wsRef.current.send(JSON.stringify({
          type:"chat",
          payload:{
            message,
            messageId: `msg-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
            replyTo: selectedReply
              ? {
                  senderName: selectedReply.senderName,
                  message: selectedReply.message,
                  imageUrl: selectedReply.imageUrl
                }
              : undefined
          }
        }));
        messageRef.current!.value = '';
        setSelectedReply(null);
      } else if (!wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) {
        setError('Not connected. Please wait for connection...');
      }
    }
  };

  const handleAddClick = () => {
    fileInputRef.current?.click();
  };

  const handleFileSelected = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';

    if (!file) return;

    if (!file.type.startsWith('image/')) {
      setError('Only image files are supported for now.');
      setTimeout(() => setError(''), 3000);
      return;
    }

    const maxBytes = 3 * 1024 * 1024;
    if (file.size > maxBytes) {
      setError('Image too large. Please use an image smaller than 3MB.');
      setTimeout(() => setError(''), 3000);
      return;
    }

    if (!wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) {
      setError('Not connected. Please wait for connection...');
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      const imageUrl = typeof reader.result === 'string' ? reader.result : '';
      if (!imageUrl) {
        setError('Failed to read image file.');
        return;
      }

      wsRef.current?.send(JSON.stringify({
        type: "chat",
        payload: {
          message: 'sent an image',
          imageUrl
        }
      }));
    };
    reader.onerror = () => {
      setError('Failed to read image file.');
    };
    reader.readAsDataURL(file);
  };

  const handleKeyPress = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      handleSendMessage();
      sendTypingStatus(false);
    }
  };

  const sendTypingStatus = (isTyping: boolean) => {
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({
        type: "typing",
        payload: { isTyping }
      }));
    }
    isTypingRef.current = isTyping;
  };

  const handleInputChange = () => {
    if (!isTypingRef.current) {
      sendTypingStatus(true);
    }
    
    if (typingTimeoutRef.current) {
      clearTimeout(typingTimeoutRef.current);
    }
    
    typingTimeoutRef.current = setTimeout(() => {
      sendTypingStatus(false);
    }, 2000);
  };

  const handleApproveJoin = (requestId: string) => {
    setJoinRequests(prev => prev.filter(req => req.requestId !== requestId));
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({
        type: "approve_join",
        payload: { roomId, requestId }
      }));
    }
  };

  const handleRejectJoin = (requestId: string) => {
    setJoinRequests(prev => prev.filter(req => req.requestId !== requestId));
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({
        type: "reject_join",
        payload: { roomId, requestId }
      }));
    }
  };

  const handleKickUser = (targetUserId: string) => {
    if (!isCreator) return;
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({
        type: "kick_user",
        payload: { roomId, targetUserId }
      }));
    }
  };

  const handleMicClick = async () => {
    if (isRecording) {
      recorderRef.current?.stop();
      setIsRecording(false);
      return;
    }
    if (!wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) {
      setError('Not connected. Please wait for connection...');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream);
      recorderRef.current = recorder;
      recordedChunksRef.current = [];

      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) {
          recordedChunksRef.current.push(event.data);
        }
      };

      recorder.onstop = () => {
        const blob = new Blob(recordedChunksRef.current, { type: recorder.mimeType || 'audio/webm' });
        const reader = new FileReader();
        reader.onload = () => {
          const audioUrl = typeof reader.result === 'string' ? reader.result : '';
          if (audioUrl && wsRef.current?.readyState === WebSocket.OPEN) {
            wsRef.current.send(JSON.stringify({
              type: "chat",
              payload: {
                message: 'sent a voice note',
                audioUrl
              }
            }));
          }
        };
        reader.readAsDataURL(blob);
        stream.getTracks().forEach(track => track.stop());
      };

      recorder.start();
      setIsRecording(true);
      setError('');
    } catch {
      setError('Microphone permission denied or unavailable.');
    }
  };

  const startCall = async (withVideo: boolean, targetUserId?: string) => {
    const targetUser = targetUserId
      ? users.find(u => u.id === targetUserId)
      : users.find(u => u.name !== currentUserName);
    if (!targetUser) {
      setError('No other user available in room for call.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: withVideo });
      localStreamRef.current = stream;
      if (localVideoRef.current) {
        localVideoRef.current.srcObject = stream;
      }
      const pc = createPeerConnection(targetUser.id);
      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      setIsCallActive(true);
      setIsVideoCall(withVideo);
      sendWebRTCSignal(targetUser.id, { type: 'offer', sdp: offer, withVideo });
    } catch {
      setError(withVideo ? 'Unable to start video call.' : 'Unable to start audio call.');
      cleanupCallResources();
    }
  };

  const acceptIncomingCall = async () => {
    if (!incomingCall || !incomingOffer) return;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: incomingCall.withVideo });
      localStreamRef.current = stream;
      if (localVideoRef.current) {
        localVideoRef.current.srcObject = stream;
      }
      const pc = createPeerConnection(incomingCall.fromUserId);
      await pc.setRemoteDescription(new RTCSessionDescription(incomingOffer));

      // Flush any ICE candidates that arrived before the peer connection was ready
      for (const candidate of pendingIceCandidatesRef.current) {
        await pc.addIceCandidate(new RTCIceCandidate(candidate)).catch(() => {});
      }
      pendingIceCandidatesRef.current = [];

      const answer = await pc.createAnswer();
      await pc.setLocalDescription(answer);
      setIsCallActive(true);
      setIsVideoCall(incomingCall.withVideo);
      sendWebRTCSignal(incomingCall.fromUserId, { type: 'answer', sdp: answer });
      setIncomingCall(null);
      setIncomingOffer(null);
    } catch {
      setError('Unable to accept incoming call.');
      cleanupCallResources();
    }
  };

  const rejectIncomingCall = () => {
    if (incomingCall) {
      sendWebRTCSignal(incomingCall.fromUserId, { type: 'call_end' });
    }
    setIncomingCall(null);
    setIncomingOffer(null);
  };

  const endCall = () => {
    if (activeCallPeerIdRef.current) {
      sendWebRTCSignal(activeCallPeerIdRef.current, { type: 'call_end' });
    }
    cleanupCallResources();
  };
  
  useEffect(() => {
    if (!roomId) return;
    let shouldReconnect = true;

    const connectSocket = () => {
      if (!roomId) return;

      if (wsRef.current) {
        wsRef.current.close();
      }

      setIsConnecting(true);
      hasConnectedRef.current = false;

      if (connectionTimeoutRef.current) {
        clearTimeout(connectionTimeoutRef.current);
      }

      wsRef.current = new WebSocket("ws://localhost:8080");

      connectionTimeoutRef.current = setTimeout(() => {
        if (wsRef.current?.readyState !== WebSocket.OPEN && !hasConnectedRef.current) {
          setIsConnecting(false);
          if (wsRef.current) {
            wsRef.current.close();
          }
        }
      }, 5000);

      wsRef.current.onopen = () => {
        hasConnectedRef.current = true;
        reconnectAttemptRef.current = 0;
        if (connectionTimeoutRef.current) {
          clearTimeout(connectionTimeoutRef.current);
          connectionTimeoutRef.current = null;
        }
        setIsConnecting(false);
        setIsReconnecting(false);
        setError('');

        if (wsRef.current?.readyState === WebSocket.OPEN) {
          wsRef.current.send(JSON.stringify({
            type: action,
            payload: {
              roomId: roomId,
              userName: currentUserName,
              avatar: currentUserAvatar
            }
          }));
        }
      };

      wsRef.current.onmessage = (event) => {
        try {
          const data = JSON.parse(event.data as string) as {
            type: string;
            message?: string;
            isCreator?: boolean;
            avatar?: number;
            userName?: string;
            requestId?: string;
            users?: Array<{ id: string; name: string; avatar: number; isCreator?: boolean }>;
            payload?: {
              userName?: string;
              avatar?: number;
              requestId?: string;
              messageId?: string;
              message?: string;
              senderName?: string;
              senderAvatar?: number;
              isSystemMessage?: boolean;
              isGeminiResponse?: boolean;
              imageUrl?: string;
              audioUrl?: string;
              replyTo?: { senderName: string; message?: string; imageUrl?: string };
              timestamp?: number;
              seenBy?: SeenUser[];
              fromUserId?: string;
              fromUserName?: string;
              fromUserAvatar?: number;
              data?: { type: string; sdp?: RTCSessionDescriptionInit; candidate?: RTCIceCandidateInit; withVideo?: boolean };
              isTyping?: boolean;
            };
          };
          if (data.type === "error") {
            setError(data.message || '');
            setTimeout(() => {
              router.push('/');
            }, 2000);
          } else if (data.type === "room_created") {
            setError('');
            setIsConnecting(false);
            setIsCreator(data.isCreator || false);
            if (data.avatar) {
              setCurrentUserAvatar(data.avatar);
              localStorage.setItem('selectedAvatar', String(data.avatar));
            }
          } else if (data.type === "room_joined") {
            setError('');
            setIsConnecting(false);
            if (data.avatar) {
              setCurrentUserAvatar(data.avatar);
              localStorage.setItem('selectedAvatar', String(data.avatar));
            }
          } else if (data.type === "join_request") {
            setJoinRequests(prev => [...prev, {
              userName: data.payload?.userName || '',
              avatar: data.payload?.avatar || 1,
              requestId: data.payload?.requestId || ''
            }]);
          } else if (data.type === "join_request_sent") {
            setError('Join request sent. Waiting for approval...');
            setTimeout(() => setError(''), 3000);
          } else if (data.type === "join_rejected") {
            if (data.requestId) {
              setJoinRequests(prev => prev.filter(req => req.requestId !== data.requestId));
            } else {
              setError('Not allowed');
              setTimeout(() => setError(''), 3000);
            }
          } else if (data.type === "join_approved") {
            setJoinRequests(prev => prev.filter(req => req.requestId !== data.requestId));
          } else if (data.type === "users_list") {
            setUsers(data.users || []);
          } else if (data.type === "kicked") {
            setError(data.message || 'You were removed by the room creator.');
            setTimeout(() => {
              router.push('/');
            }, 1500);
          } else if (data.type === "message_history") {
            const historyMessages = ((data as unknown as { messages: Array<{
              messageId?: string;
              message: string;
              senderName: string;
              senderAvatar: number;
              isSystemMessage?: boolean;
              isGeminiResponse?: boolean;
              hadMedia?: boolean;
              mediaType?: string;
              replyTo?: { senderName: string; message?: string };
              timestamp?: number;
            }> }).messages || []).map(msg => ({
              id: msg.messageId,
              message: msg.hadMedia 
                ? (msg.mediaType === 'image' 
                    ? `📷 ${msg.senderName} shared an image` 
                    : `🎙 ${msg.senderName} sent a voice note`)
                : msg.message,
              senderName: msg.senderName,
              senderAvatar: msg.senderAvatar,
              isSystemMessage: msg.isSystemMessage || false,
              isGeminiResponse: msg.isGeminiResponse || false,
              replyTo: msg.replyTo,
              timestamp: msg.timestamp,
              isHistory: true,
              hadMedia: msg.hadMedia || false,
              mediaType: msg.mediaType,
            }));
            setMessages(prev => [...historyMessages, ...prev]);
          } else if (data.type === "room_closed") {
            setError(data.message || 'Room has been closed.');
            setTimeout(() => {
              router.push('/');
            }, 2000);
          } else if (data.type === "message") {
            setMessages(m => [...m, {
              id: data.payload?.messageId,
              message: data.payload?.message || '',
              senderName: data.payload?.senderName || '',
              senderAvatar: data.payload?.senderAvatar || 1,
              isSystemMessage: data.payload?.isSystemMessage || false,
              isGeminiResponse: data.payload?.isGeminiResponse || false,
              imageUrl: data.payload?.imageUrl,
              audioUrl: data.payload?.audioUrl,
              replyTo: data.payload?.replyTo,
              timestamp: data.payload?.timestamp,
              seenBy: data.payload?.seenBy || []
            }]);
            setTypingUsers(prev => prev.filter(u => u.name !== data.payload?.senderName));
            if (data.payload?.senderName !== currentUserName) {
              sendSeenStatus(data.payload?.messageId);
            }
          } else if (data.type === "webrtc_signal") {
            const signal = data.payload?.data;
            const fromUserId = data.payload?.fromUserId;
            if (!signal || !fromUserId) {
              return;
            }
            if (signal.type === 'offer') {
              setIncomingCall({
                fromUserId,
                fromUserName: data.payload?.fromUserName || 'User',
                fromUserAvatar: data.payload?.fromUserAvatar || 1,
                withVideo: !!signal.withVideo
              });
              setIncomingOffer(signal.sdp || null);
            } else if (signal.type === 'answer' && peerRef.current && signal.sdp) {
              peerRef.current.setRemoteDescription(new RTCSessionDescription(signal.sdp))
                .then(async () => {
                  // Flush any ICE candidates that arrived before the answer
                  for (const candidate of pendingIceCandidatesRef.current) {
                    await peerRef.current?.addIceCandidate(new RTCIceCandidate(candidate)).catch(() => {});
                  }
                  pendingIceCandidatesRef.current = [];
                })
                .catch(() => {
                  setError('Failed to establish call.');
                });
            } else if (signal.type === 'ice-candidate' && signal.candidate) {
              if (peerRef.current && peerRef.current.remoteDescription) {
                // Peer connection is ready — apply immediately
                peerRef.current.addIceCandidate(new RTCIceCandidate(signal.candidate)).catch(() => {
                  setError('Network issue during call.');
                });
              } else {
                // Peer connection not ready yet — queue for later
                pendingIceCandidatesRef.current.push(signal.candidate);
              }
            } else if (signal.type === 'call_end') {
              cleanupCallResources();
            }
          } else if (data.type === "typing") {
            setTypingUsers(prev => {
              if (data.payload?.isTyping) {
                const withoutUser = prev.filter(u => u.name !== data.payload?.userName);
                return [...withoutUser, { name: data.payload?.userName || '', avatar: data.payload?.avatar || 1 }];
              }
              return prev.filter(u => u.name !== data.payload?.userName);
            });
          } else if (data.type === "message_seen") {
            setMessages(prev =>
              prev.map(msg =>
                msg.id === data.payload?.messageId
                  ? { ...msg, seenBy: data.payload?.seenBy || [] }
                  : msg
              )
            );
          }
        } catch (e) {
          console.error('Failed to parse message:', e);
        }
      };

      wsRef.current.onerror = () => {
        // Browser WebSocket onerror intentionally exposes no details (security design).
        // The close code and reason are available in onclose below.
      };

      wsRef.current.onclose = (event) => {
        if (connectionTimeoutRef.current) {
          clearTimeout(connectionTimeoutRef.current);
          connectionTimeoutRef.current = null;
        }
        setIsConnecting(false);
        setTypingUsers([]);
        cleanupCallResources();
        if (!shouldReconnect) return;

        reconnectAttemptRef.current += 1;
        const delay = Math.min(1000 * Math.pow(2, reconnectAttemptRef.current - 1), 5000);
        setIsReconnecting(true);

        // event.code 1000 = normal closure, 1006 = abnormal (server unreachable)
        const reason = event.reason || (event.code === 1006 ? 'Server unreachable' : `Code ${event.code}`);
        setError(`Connection lost (${reason}). Reconnecting... (attempt ${reconnectAttemptRef.current})`);

        reconnectTimeoutRef.current = setTimeout(() => {
          connectSocket();
        }, delay);
      };
    };

    setError('');
    connectSocket();

    return () => {
      shouldReconnect = false;
      if (connectionTimeoutRef.current) {
        clearTimeout(connectionTimeoutRef.current);
        connectionTimeoutRef.current = null;
      }
      if (reconnectTimeoutRef.current) {
        clearTimeout(reconnectTimeoutRef.current);
        reconnectTimeoutRef.current = null;
      }
      if (wsRef.current) {
        wsRef.current.close();
        wsRef.current = null;
      }
      cleanupCallResources();
      if (typingTimeoutRef.current) {
        clearTimeout(typingTimeoutRef.current);
      }
      isTypingRef.current = false;
      setIsReconnecting(false);
    };
  }, [roomId, action, router, currentUserName, currentUserAvatar]);

  // ─── Helper: is this message from the current user? ───
  const isOwnMessage = (senderName: string) => senderName === currentUserName;

  return (
    <div
      className={`h-screen flex relative transition-colors duration-500 chat-page-enter ${
        isDarkTheme ? 'bg-[#0e0e0e]' : 'bg-[#f8f8fa]'
      }`}
      onClick={() => {
        setShowUsersBox(false);
        setShowJoinRequestsBox(false);
      }}
    >
      {isDarkTheme && <ChatBackground />}
      
      {/* ── Left Sidebar ── */}
      <div className={`w-16 flex flex-col items-center py-4 transition-colors duration-300 z-10 ${
        isDarkTheme 
          ? 'bg-[#131313]' 
          : 'bg-white shadow-[1px_0_0_rgba(0,0,0,0.06)]'
      }`}>
        <div className="flex-1"></div>
        
        {/* LetIn Icon */}
        <div className="relative">
          <button 
            onClick={(e) => {
              e.stopPropagation();
              if(isCreator) {
                setShowJoinRequestsBox(!showJoinRequestsBox);
              }
            }}
            className={`p-2.5 rounded-xl transition-all duration-200 ${
              isDarkTheme ? 'hover:bg-[#1f2020]' : 'hover:bg-gray-100'
            }`}
          >
            <LetInIcon size={22} color={isDarkTheme ? "#adaaaa" : "#6b6b6b"} />
          </button>
          {isCreator && joinRequests.length > 0 && (
            <div className="absolute -top-0.5 -right-0.5 w-3 h-3 rounded-full bg-[#ff6e84] animate-pulse shadow-[0_0_8px_rgba(255,110,132,0.5)]"></div>
          )}
        </div>
      </div>
      
      {/* ── Main Content ── */}
      <div className="flex-1 flex flex-col relative z-10">
        
        {/* Contact Palette (top-right) */}
        <div className="absolute top-4 right-4 z-50" onClick={(e) => e.stopPropagation()}>
          <ContactPalette isDarkTheme={isDarkTheme} onToggleTheme={toggleTheme} />
        </div>

        {/* Error Toast */}
        {error && !isConnecting && !isReconnecting && (
          <div className='absolute top-4 left-1/2 transform -translate-x-1/2 z-50 animate-slide-up'>
            <div className='bg-[#a70138] text-white px-5 py-2.5 rounded-xl text-sm font-medium shadow-[0_4px_24px_rgba(167,1,56,0.3)]'>
              {error}
            </div>
          </div>
        )}

        {/* Reconnecting Banner */}
        {isReconnecting && (
          <div className='absolute top-0 left-0 right-0 z-50'>
            <div className='bg-gradient-to-r from-[#7e51ff] to-[#689cff] text-white px-4 py-2 text-center text-sm font-medium flex items-center justify-center gap-2'>
              <div className="w-3 h-3 border-2 border-white/30 border-t-white rounded-full animate-spin"></div>
              Reconnecting to room...
            </div>
          </div>
        )}

        {/* ── Gemini API Key Modal ── */}
        {showApiKeyModal && (
          <div 
            className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center z-50"
            onClick={() => setShowApiKeyModal(false)}
          >
            <div 
              className={`rounded-2xl p-6 max-w-md w-full mx-4 animate-fade-in-scale ${
                isDarkTheme 
                  ? 'glass-panel shadow-[0_0_60px_rgba(0,0,0,0.5)]' 
                  : 'bg-white shadow-[0_8px_40px_rgba(0,0,0,0.15)]'
              }`}
              onClick={(e) => e.stopPropagation()}
            >
              <h3 className={`text-lg font-manrope font-bold mb-3 ${isDarkTheme ? 'text-white' : 'text-gray-900'}`}>
                Gemini API Key Required
              </h3>
              <p className={`text-sm mb-4 ${isDarkTheme ? 'text-[#adaaaa]' : 'text-gray-500'}`}>
                Enter your Google Gemini API key to use AI features.
                <br />
                <a 
                  href="https://makersuite.google.com/app/apikey" 
                  target="_blank" 
                  rel="noopener noreferrer"
                  className="text-[#689cff] hover:text-[#b6a0ff] transition-colors"
                >
                  Get your free API key here →
                </a>
              </p>
              <input
                type="text"
                value={apiKeyInput}
                onChange={(e) => setApiKeyInput(e.target.value)}
                placeholder="Paste your API key..."
                className={`w-full px-4 py-3 rounded-xl focus:outline-none transition-all duration-200 mb-4 text-sm ${
                  isDarkTheme 
                    ? 'bg-[#262626] text-white placeholder:text-[#767575] focus:shadow-[0_0_0_2px_rgba(182,160,255,0.3)]' 
                    : 'bg-[#f0f0f2] text-gray-900 placeholder:text-gray-400 focus:shadow-[0_0_0_2px_rgba(104,156,255,0.3)]'
                }`}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    handleApiKeySubmit();
                  }
                }}
                autoFocus
              />
              <div className="flex gap-2.5">
                <button
                  onClick={handleApiKeySubmit}
                  className="flex-1 px-4 py-2.5 rounded-xl font-manrope font-semibold text-sm gradient-primary text-white glow-primary hover:glow-primary-hover transition-all duration-200"
                >
                  Save & Continue
                </button>
                <button
                  onClick={() => {
                    setShowApiKeyModal(false);
                    setApiKeyInput('');
                    setPendingGeminiPrompt(null);
                    setIsGeminiLoading(false);
                  }}
                  className={`px-4 py-2.5 rounded-xl font-manrope font-semibold text-sm transition-all duration-200 ${
                    isDarkTheme ? 'bg-[#262626] text-[#adaaaa] hover:bg-[#2c2c2c]' : 'bg-gray-100 text-gray-600 hover:bg-gray-200'
                  }`}
                >
                  Cancel
                </button>
              </div>
            </div>
          </div>
        )}

        {/* ── Incoming Call Modal ── */}
        {incomingCall && !isCallActive && (
          <div className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center z-50">
            <div className={`rounded-2xl p-6 w-full max-w-sm animate-fade-in-scale ${
              isDarkTheme ? 'glass-panel' : 'bg-white shadow-lg'
            }`}>
              <div className="flex items-center gap-3 mb-5">
                <div className="avatar-glow rounded-full">
                  <img src={`/${incomingCall.fromUserAvatar}.png`} alt={incomingCall.fromUserName} className="w-14 h-14 rounded-full" />
                </div>
                <div>
                  <div className={`font-manrope font-bold text-lg ${isDarkTheme ? 'text-white' : 'text-gray-900'}`}>
                    {incomingCall.fromUserName}
                  </div>
                  <div className={`text-sm ${isDarkTheme ? 'text-[#adaaaa]' : 'text-gray-500'}`}>
                    {incomingCall.withVideo ? 'Incoming video call' : 'Incoming audio call'}
                  </div>
                </div>
              </div>
              <div className="flex gap-3">
                <button onClick={acceptIncomingCall} className="flex-1 py-2.5 rounded-xl bg-emerald-500 text-white font-semibold hover:bg-emerald-400 transition-all duration-200 shadow-[0_0_12px_rgba(16,185,129,0.3)]">
                  Accept
                </button>
                <button onClick={rejectIncomingCall} className="flex-1 py-2.5 rounded-xl bg-[#ff6e84] text-white font-semibold hover:bg-[#ff8a9c] transition-all duration-200 shadow-[0_0_12px_rgba(255,110,132,0.3)]">
                  Reject
                </button>
              </div>
            </div>
          </div>
        )}

        {/* ── Active Call Panel ── */}
        {isCallActive && (
          <div className={`absolute left-20 top-16 z-40 p-4 rounded-2xl animate-fade-in-scale ${
            isDarkTheme 
              ? 'glass-panel shadow-[0_0_40px_rgba(0,0,0,0.4)]' 
              : 'bg-white shadow-lg'
          }`}>
            <div className={`text-xs font-manrope font-semibold mb-3 label-meta ${isDarkTheme ? 'text-[#b6a0ff]' : 'text-blue-600'}`}>
              {isVideoCall ? 'VIDEO CALL ACTIVE' : 'AUDIO CALL ACTIVE'}
            </div>
            <audio ref={remoteAudioRef} autoPlay />
            <div className="flex gap-2">
              <video ref={localVideoRef} autoPlay playsInline muted className={`w-32 h-24 rounded-xl object-cover ${isVideoCall ? '' : 'hidden'}`} />
              <video ref={remoteVideoRef} autoPlay playsInline className={`w-32 h-24 rounded-xl object-cover ${isVideoCall ? '' : 'hidden'}`} />
            </div>
            <button onClick={endCall} className="mt-3 w-full py-2 rounded-xl bg-[#ff6e84] text-white text-sm font-semibold hover:bg-[#ff8a9c] transition-all duration-200">
              End Call
            </button>
          </div>
        )}

        {/* ── Chat Messages Area ── */}
        <div className='flex justify-center pt-16 pb-4 px-4 flex-1 min-h-0'>
          <div className={`w-full max-w-3xl flex flex-col rounded-2xl overflow-hidden transition-colors duration-300 ${
            isDarkTheme 
              ? 'bg-[#131313]/80 backdrop-blur-sm' 
              : 'bg-white/80 backdrop-blur-sm shadow-[0_2px_24px_rgba(0,0,0,0.06)]'
          }`}>

            {/* ── Sticky Header ── */}
            <div className={`sticky top-0 z-20 px-5 py-3.5 flex items-center justify-between transition-colors duration-300 ${
              isDarkTheme 
                ? 'bg-[#131313]/90 backdrop-blur-md' 
                : 'bg-white/90 backdrop-blur-md'
            }`}>
              {/* Room ID */}
              <div className='flex items-center gap-2.5'>
                <div className={`w-2 h-2 rounded-full ${isReconnecting ? 'bg-yellow-400' : 'bg-emerald-400'} shadow-[0_0_6px_rgba(52,211,153,0.5)]`}></div>
                <span className={`text-sm font-manrope font-semibold ${isDarkTheme ? 'text-white' : 'text-gray-900'}`}>
                  {roomId}
                </span>
                <button 
                  onClick={(e) => {
                    e.stopPropagation();
                    handleCopyRoomId();
                  }}
                  className={`relative p-1.5 rounded-lg transition-all duration-200 group ${
                    isDarkTheme ? 'hover:bg-[#1f2020]' : 'hover:bg-gray-100'
                  }`}
                >
                  <CopyIcon color={isDarkTheme ? "#767575" : "#999"} />
                  <span className={`absolute top-full left-1/2 transform -translate-x-1/2 mt-2 px-2 py-1 text-[10px] rounded-lg opacity-0 group-hover:opacity-100 transition-opacity whitespace-nowrap pointer-events-none font-medium ${
                    isDarkTheme ? 'bg-[#262626] text-white' : 'bg-gray-800 text-white'
                  }`}>
                    {copied ? '✓ Copied' : 'Copy ID'}
                  </span>
                </button>
                {users.length > 0 && (
                  <span className={`text-xs px-2 py-0.5 rounded-full ${
                    isDarkTheme ? 'bg-[#1f2020] text-[#adaaaa]' : 'bg-gray-100 text-gray-500'
                  }`}>
                    {users.length} online
                  </span>
                )}
              </div>

              {/* Action Icons */}
              <div className='flex gap-1'>
                <button 
                  onClick={(e) => {
                    e.stopPropagation();
                    setShowUsersBox(!showUsersBox);
                  }}
                  className={`relative p-2 rounded-xl transition-all duration-200 group ${
                    isDarkTheme ? 'hover:bg-[#1f2020]' : 'hover:bg-gray-100'
                  }`}
                >
                  <TeamIcon size={20} color={isDarkTheme ? "#adaaaa" : "#6b6b6b"} />
                  <span className={`absolute top-full left-1/2 transform -translate-x-1/2 mt-2 px-2 py-1 text-[10px] rounded-lg opacity-0 group-hover:opacity-100 transition-opacity whitespace-nowrap pointer-events-none font-medium ${
                    isDarkTheme ? 'bg-[#262626] text-white' : 'bg-gray-800 text-white'
                  }`}>
                    Team
                  </span>
                </button>
              </div>
              <div className="absolute left-1/2 -translate-x-1/2 pointer-events-none">
                <Logo color={isDarkTheme ? '#fcfcfc' : '#0a0a0f'} className="h-14 w-auto opacity-90" />
              </div>
            </div>

            {/* ── Messages Scroll Area ── */}
            <div className={`flex-1 overflow-y-auto px-5 py-4 flex flex-col gap-4 ${
              isDarkTheme ? 'scrollbar-obsidian' : 'scrollbar-light'
            }`}>
              {messages.map((msg, index) => (
                msg.isSystemMessage ? (
                  /* ── System Message ── */
                  <div key={index} className='flex justify-center items-center w-full my-1'>
                    <span className={`label-meta ${isDarkTheme ? 'text-[#767575]' : 'text-gray-400'}`}>
                      {msg.message}
                    </span>
                  </div>
                ) : (
                  /* ── Chat Message ── */
                  <div
                    key={index}
                    className={`flex items-start gap-3 max-w-[75%] ${
                      isOwnMessage(msg.senderName) ? 'self-end flex-row-reverse' : 'self-start'
                    }`}
                  >
                    {/* Avatar */}
                    <div className='flex-shrink-0'>
                      {msg.isGeminiResponse ? (
                        <div className="w-9 h-9 rounded-full flex items-center justify-center text-base bg-gradient-to-br from-[#7e51ff] to-[#689cff] shadow-[0_0_12px_rgba(126,81,255,0.3)]">
                          ✦
                        </div>
                      ) : (
                        <img 
                          src={`/${msg.senderAvatar}.png`} 
                          alt={msg.senderName}
                          className={`w-9 h-9 object-contain rounded-full ${
                            isOwnMessage(msg.senderName) ? 'avatar-glow' : ''
                          }`}
                        />
                      )}
                    </div>

                    {/* Bubble */}
                    <div className={`flex flex-col ${isOwnMessage(msg.senderName) ? 'items-end' : 'items-start'}`}>
                      {/* Sender name */}
                      <span className={`label-meta mb-1 ${
                        msg.isGeminiResponse 
                          ? 'text-[#b6a0ff]' 
                          : isDarkTheme ? 'text-[#767575]' : 'text-gray-400'
                      }`}>
                        {msg.senderName}
                        {msg.isGeminiResponse && ' ✦'}
                      </span>

                      <div className={`px-4 py-2.5 rounded-2xl transition-colors duration-200 whitespace-pre-line break-words text-[14px] leading-relaxed ${
                        msg.isGeminiResponse 
                          ? isDarkTheme 
                            ? 'bg-gradient-to-br from-[#1f2020] to-[#191a1a] border border-[#484848]/30 text-[#e8e8ea]' 
                            : 'bg-gradient-to-br from-purple-50 to-blue-50 border border-purple-200/50 text-gray-800'
                          : isOwnMessage(msg.senderName)
                            ? 'bg-gradient-to-br from-[#7e51ff]/80 to-[#689cff]/80 text-white'
                            : isDarkTheme 
                              ? 'bg-[#1f2020] text-[#e8e8ea]' 
                              : 'bg-white text-gray-800 shadow-[0_1px_4px_rgba(0,0,0,0.06)]'
                      }`}>
                        {/* Reply preview */}
                        {msg.replyTo && (
                          <div className={`mb-2 px-3 py-1.5 rounded-xl text-xs ${
                            isDarkTheme
                              ? 'bg-black/20 border-l-2 border-[#b6a0ff]/50 text-[#adaaaa]'
                              : 'bg-gray-50 border-l-2 border-blue-300 text-gray-600'
                          }`}>
                            <div className="font-semibold font-manrope">{msg.replyTo.senderName}</div>
                            <div className="truncate opacity-80">{msg.replyTo.message || (msg.replyTo.imageUrl ? '📷 Image' : '')}</div>
                          </div>
                        )}
                        {/* Media placeholder for historical messages */}
                        {msg.isHistory && msg.hadMedia ? (
                          <span className={`italic ${isDarkTheme ? 'text-[#767575]' : 'text-gray-400'}`}>
                            {msg.message}
                          </span>
                        ) : msg.message}
                        
                        {/* Image */}
                        {msg.imageUrl && (
                          <div className="mt-2.5">
                            {(() => {
                              const imageKey = msg.id || `idx-${index}`;
                              const status = imageStatus[imageKey] || 'loading';
                              return (
                                <>
                                  {status === 'loading' && (
                                    <div className={`flex items-center gap-2 text-sm mb-2 ${isDarkTheme ? 'text-[#adaaaa]' : 'text-gray-500'}`}>
                                      <div className="w-3 h-3 border-2 border-current/30 border-t-current rounded-full animate-spin"></div>
                                      Generating image...
                                    </div>
                                  )}
                                  {status === 'error' && (
                                    <p className="text-sm mb-2 text-[#ff6e84]">Failed to generate image</p>
                                  )}
                                  <img
                                    src={msg.imageUrl}
                                    alt="Shared image"
                                    referrerPolicy="no-referrer"
                                    className="rounded-xl max-w-full max-h-96 object-contain"
                                    style={{ display: status === 'loaded' ? 'block' : 'none' }}
                                    onLoad={() => {
                                      setImageStatus(prev => ({ ...prev, [imageKey]: 'loaded' }));
                                    }}
                                    onError={(e) => {
                                      const img = e.currentTarget;
                                      const src = img.src;
                                      if (src.includes('enter.pollinations.ai')) {
                                        img.src = src.replace('enter.pollinations.ai', 'image.pollinations.ai');
                                        return;
                                      }
                                      setImageStatus(prev => ({ ...prev, [imageKey]: 'error' }));
                                    }}
                                  />
                                </>
                              );
                            })()}
                            <div className="flex justify-end mt-2">
                              <a
                                href={msg.imageUrl}
                                download={`chat-image-${msg.id || 'file'}.png`}
                                className={`text-xs px-3 py-1 rounded-lg transition-all duration-200 ${
                                  isDarkTheme ? 'bg-[#262626] text-[#adaaaa] hover:bg-[#2c2c2c]' : 'bg-gray-100 text-gray-600 hover:bg-gray-200'
                                }`}
                              >
                                ↓ Download
                              </a>
                            </div>
                          </div>
                        )}
                        {/* Audio */}
                        {msg.audioUrl && (
                          <div className="mt-2.5">
                            <audio controls src={msg.audioUrl} className="w-full max-w-xs" />
                          </div>
                        )}
                      </div>

                      {/* Timestamp + Seen */}
                      <div className={`mt-1 flex items-center gap-2 ${
                        isOwnMessage(msg.senderName) ? 'flex-row-reverse' : ''
                      }`}>
                        <span className={`label-meta ${isDarkTheme ? 'text-[#484848]' : 'text-gray-300'}`}>
                          {formatMessageTime(msg.timestamp)}
                        </span>
                        {msg.seenBy && msg.seenBy.filter(user => user.name !== msg.senderName).length > 0 && (
                          <div className='flex items-center gap-1'>
                            <div className='flex -space-x-1.5'>
                              {msg.seenBy
                                .filter(user => user.name !== msg.senderName)
                                .slice(0, 5)
                                .map((user) => (
                                  <img
                                    key={`${msg.id}-${user.name}`}
                                    src={`/${user.avatar}.png`}
                                    alt={user.name}
                                    title={user.name}
                                    className={`w-4 h-4 rounded-full border ${isDarkTheme ? 'border-[#131313]' : 'border-white'}`}
                                  />
                                ))}
                            </div>
                          </div>
                        )}
                      </div>

                      {/* Reply button */}
                      {!msg.isSystemMessage && (
                        <button
                          onClick={() =>
                            setSelectedReply({
                              id: msg.id,
                              senderName: msg.senderName,
                              message: msg.message,
                              imageUrl: msg.imageUrl
                            })
                          }
                          className={`mt-0.5 text-xs transition-all duration-200 opacity-0 hover:opacity-100 focus:opacity-100 ${
                            isDarkTheme ? 'text-[#484848] hover:text-[#b6a0ff]' : 'text-gray-300 hover:text-blue-500'
                          }`}
                        >
                          Reply
                        </button>
                      )}
                    </div>
                  </div>
                )
              ))}

              {/* Gemini Loading */}
              {isGeminiLoading && (
                <div className='flex items-start gap-3 max-w-[75%] self-start'>
                  <div className='flex-shrink-0'>
                    <div className="w-9 h-9 rounded-full flex items-center justify-center text-base bg-gradient-to-br from-[#7e51ff] to-[#689cff] shadow-[0_0_12px_rgba(126,81,255,0.3)] animate-pulse-glow">
                      ✦
                    </div>
                  </div>
                  <div className='flex flex-col'>
                    <span className='label-meta mb-1 text-[#b6a0ff]'>GEMINI AI ✦</span>
                    <div className={`px-4 py-3 rounded-2xl ${
                      isDarkTheme 
                        ? 'bg-gradient-to-br from-[#1f2020] to-[#191a1a] border border-[#484848]/30' 
                        : 'bg-gradient-to-br from-purple-50 to-blue-50 border border-purple-200/50'
                    }`}>
                      <div className="flex items-center gap-2.5">
                        <div className="flex gap-1">
                          <div className={`w-2 h-2 rounded-full dot-bounce-1 ${isDarkTheme ? 'bg-[#b6a0ff]' : 'bg-purple-500'}`}></div>
                          <div className={`w-2 h-2 rounded-full dot-bounce-2 ${isDarkTheme ? 'bg-[#689cff]' : 'bg-blue-500'}`}></div>
                          <div className={`w-2 h-2 rounded-full dot-bounce-3 ${isDarkTheme ? 'bg-[#ff96bb]' : 'bg-pink-500'}`}></div>
                        </div>
                        <span className={`text-sm ${isDarkTheme ? 'text-[#adaaaa]' : 'text-gray-500'}`}>Thinking...</span>
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* Typing Indicators */}
              {typingUsers.length > 0 && (
                <div className='flex flex-col gap-2 max-w-[75%] self-start'>
                  {typingUsers.map((typingUser) => (
                    <div key={typingUser.name} className='flex items-start gap-3'>
                      <div className='flex-shrink-0'>
                        <img
                          src={`/${typingUser.avatar}.png`}
                          alt={typingUser.name}
                          className="w-9 h-9 object-contain rounded-full"
                        />
                      </div>
                      <div className='flex flex-col'>
                        <span className={`label-meta mb-1 ${isDarkTheme ? 'text-[#484848]' : 'text-gray-300'}`}>
                          {typingUser.name}
                        </span>
                        <div className={`px-4 py-3 rounded-2xl ${isDarkTheme ? 'bg-[#1f2020]' : 'bg-gray-100'}`}>
                          <div className="flex gap-1">
                            <div className={`w-1.5 h-1.5 rounded-full dot-bounce-1 ${isDarkTheme ? 'bg-[#767575]' : 'bg-gray-400'}`}></div>
                            <div className={`w-1.5 h-1.5 rounded-full dot-bounce-2 ${isDarkTheme ? 'bg-[#767575]' : 'bg-gray-400'}`}></div>
                            <div className={`w-1.5 h-1.5 rounded-full dot-bounce-3 ${isDarkTheme ? 'bg-[#767575]' : 'bg-gray-400'}`}></div>
                          </div>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
              <div ref={messagesEndRef} />
            </div>
          </div>
        </div>

        {/* ── Users Panel ── */}
        {showUsersBox && (
          <div
            className={`absolute right-8 top-20 rounded-2xl p-5 z-30 animate-fade-in-scale min-w-[280px] ${
              isDarkTheme 
                ? 'glass-panel shadow-[0_0_60px_rgba(0,0,0,0.5)]' 
                : 'glass-panel-light shadow-[0_8px_40px_rgba(0,0,0,0.12)]'
            }`}
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className={`text-base font-manrope font-bold mb-4 text-center ${isDarkTheme ? 'text-white' : 'text-gray-900'}`}>
              Team
            </h3>
            <div className="space-y-1.5">
              {users.length > 0 ? (
                users.map((user, index) => {
                  const isCurrentUser = user.name === currentUserName;
                  const isHost = user.isCreator || false;
                  return (
                    <div key={index} className={`flex items-center justify-between gap-3 p-2.5 rounded-xl transition-all duration-200 ${
                      isDarkTheme ? 'hover:bg-[#1f2020]' : 'hover:bg-gray-50'
                    }`}>
                      <div className="flex items-center gap-3 flex-1">
                        <img 
                          src={`/${user.avatar}.png`} 
                          alt={user.name}
                          className={`w-9 h-9 object-contain rounded-full flex-shrink-0 ${isHost ? 'avatar-glow' : ''}`}
                        />
                        <span className={`text-sm font-medium ${isDarkTheme ? 'text-white' : 'text-gray-900'}`}>{user.name}</span>
                      </div>
                      <div className="flex items-center gap-1.5">
                        {/* Call buttons — creator can call any other user */}
                        {isCreator && !isCurrentUser && !isCallActive && (
                          <>
                            <button
                              onClick={(e) => { e.stopPropagation(); startCall(false, user.id); }}
                              className={`w-7 h-7 flex items-center justify-center rounded-lg transition-all duration-200 ${
                                isDarkTheme ? 'hover:bg-[#b6a0ff]/10' : 'hover:bg-violet-50'
                              }`}
                              title={`Voice call ${user.name}`}
                            >
                              <CallIcon color={isDarkTheme ? "#767575" : "#999"} className="w-3.5 h-3.5" />
                            </button>
                            <button
                              onClick={(e) => { e.stopPropagation(); startCall(true, user.id); }}
                              className={`w-7 h-7 flex items-center justify-center rounded-lg transition-all duration-200 ${
                                isDarkTheme ? 'hover:bg-[#689cff]/10' : 'hover:bg-blue-50'
                              }`}
                              title={`Video call ${user.name}`}
                            >
                              <VideoIcon color={isDarkTheme ? "#767575" : "#999"} className="w-3.5 h-3.5" />
                            </button>
                          </>
                        )}
                        {isCreator && !isHost && !isCurrentUser && (
                          <button
                            onClick={() => handleKickUser(user.id)}
                            className={`w-6 h-6 flex items-center justify-center rounded-lg text-xs transition-all duration-200 ${
                              isDarkTheme ? 'text-[#767575] hover:text-[#ff6e84] hover:bg-[#ff6e84]/10' : 'text-gray-400 hover:text-red-500 hover:bg-red-50'
                            }`}
                            title={`Remove ${user.name}`}
                          >
                            ✕
                          </button>
                        )}
                        {isHost && (
                          <span className="label-meta px-2 py-0.5 rounded-full bg-gradient-to-r from-[#b6a0ff] to-[#689cff] text-white font-bold" style={{ fontSize: '0.6rem' }}>
                            HOST
                          </span>
                        )}
                        {isCurrentUser && !isHost && (
                          <span className={`label-meta px-2 py-0.5 rounded-full font-bold ${
                            isDarkTheme ? 'bg-[#262626] text-[#adaaaa]' : 'bg-gray-100 text-gray-500'
                          }`} style={{ fontSize: '0.6rem' }}>
                            YOU
                          </span>
                        )}
                      </div>
                    </div>
                  );
                })
              ) : (
                <div className={`text-sm text-center py-4 ${isDarkTheme ? 'text-[#767575]' : 'text-gray-400'}`}>No users in room</div>
              )}
            </div>
          </div>
        )}

        {/* ── Join Requests Panel ── */}
        {showJoinRequestsBox && isCreator && (
          <div
            className={`absolute left-20 bottom-20 rounded-2xl p-5 z-30 animate-fade-in-scale min-w-[320px] max-w-[400px] ${
              isDarkTheme 
                ? 'glass-panel shadow-[0_0_60px_rgba(0,0,0,0.5)]' 
                : 'glass-panel-light shadow-[0_8px_40px_rgba(0,0,0,0.12)]'
            }`}
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className={`text-base font-manrope font-bold mb-4 text-center ${isDarkTheme ? 'text-white' : 'text-gray-900'}`}>
              Join Requests
            </h3>
            <div className="space-y-2 max-h-[400px] overflow-y-auto scrollbar-obsidian">
              {joinRequests.length > 0 ? (
                joinRequests.map((request, index) => (
                  <div key={index} className={`flex items-center justify-between p-3 rounded-xl transition-colors ${
                    isDarkTheme ? 'bg-[#1f2020]' : 'bg-gray-50'
                  }`}>
                    <div className="flex items-center gap-3 flex-1">
                      <img 
                        src={`/${request.avatar}.png`} 
                        alt={request.userName}
                        className="w-9 h-9 object-contain rounded-full flex-shrink-0"
                      />
                      <span className={`text-sm font-medium ${isDarkTheme ? 'text-white' : 'text-gray-900'}`}>{request.userName}</span>
                    </div>
                    <div className="flex gap-2">
                      <button
                        onClick={() => handleApproveJoin(request.requestId)}
                        className="w-8 h-8 flex items-center justify-center rounded-lg bg-emerald-500/20 text-emerald-400 hover:bg-emerald-500/30 transition-all duration-200"
                      >
                        <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
                        </svg>
                      </button>
                      <button
                        onClick={() => handleRejectJoin(request.requestId)}
                        className="w-8 h-8 flex items-center justify-center rounded-lg bg-[#ff6e84]/20 text-[#ff6e84] hover:bg-[#ff6e84]/30 transition-all duration-200"
                      >
                        <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                        </svg>
                      </button>
                    </div>
                  </div>
                ))
              ) : (
                <div className={`text-sm text-center py-4 ${isDarkTheme ? 'text-[#767575]' : 'text-gray-400'}`}>No pending requests</div>
              )}
            </div>
          </div>
        )}

        {/* ── Chat Input ── */}
        <div className='flex justify-center pb-5 px-4 relative z-10'>
          <div className='w-full max-w-3xl'>
            {/* Reply Preview */}
            {selectedReply && (
              <div className={`mb-2.5 px-4 py-2.5 rounded-xl flex items-center justify-between gap-3 animate-slide-up ${
                isDarkTheme 
                  ? 'bg-[#191a1a] border border-[#484848]/20' 
                  : 'bg-white border border-gray-200'
              }`}>
                <div className="min-w-0">
                  <div className={`label-meta font-bold ${isDarkTheme ? 'text-[#b6a0ff]' : 'text-blue-600'}`}>
                    REPLYING TO {selectedReply.senderName.toUpperCase()}
                  </div>
                  <div className={`text-xs truncate mt-0.5 ${isDarkTheme ? 'text-[#767575]' : 'text-gray-400'}`}>
                    {selectedReply.message || (selectedReply.imageUrl ? '📷 Image' : '')}
                  </div>
                </div>
                <button
                  onClick={() => setSelectedReply(null)}
                  className={`w-6 h-6 flex items-center justify-center rounded-lg text-xs transition-all duration-200 ${
                    isDarkTheme ? 'text-[#767575] hover:text-white hover:bg-[#262626]' : 'text-gray-400 hover:text-gray-700 hover:bg-gray-100'
                  }`}
                >
                  ✕
                </button>
              </div>
            )}
            <div className='flex items-center relative'>
              {/* Plus/Attach */}
              <div className='absolute left-3.5 z-10 group'>
                <button onClick={handleAddClick} className={`p-2 rounded-xl transition-all duration-200 ${
                  isDarkTheme ? 'hover:bg-[#2c2c2c]' : 'hover:bg-gray-200'
                }`}>
                  <PlusIcon color={isDarkTheme ? "#767575" : "#999"} />
                </button>
                <span className={`absolute bottom-full left-1/2 transform -translate-x-1/2 mb-2 px-2 py-1 text-[10px] rounded-lg opacity-0 group-hover:opacity-100 transition-opacity whitespace-nowrap pointer-events-none font-medium ${
                  isDarkTheme ? 'bg-[#262626] text-white' : 'bg-gray-800 text-white'
                }`}>
                  Attach
                </span>
              </div>
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={handleFileSelected}
              />
              <input 
                ref={messageRef}
                type="text" 
                className={`w-full px-4 py-4 pl-14 pr-24 rounded-2xl focus:outline-none transition-all duration-300 text-[15px] ${
                  isDarkTheme 
                    ? 'bg-[#191a1a] text-white placeholder:text-[#767575] focus:bg-[#1f2020] focus:shadow-[0_0_0_2px_rgba(182,160,255,0.15)]' 
                    : 'bg-white text-gray-900 placeholder:text-gray-400 shadow-[0_2px_12px_rgba(0,0,0,0.06)] focus:shadow-[0_0_0_2px_rgba(104,156,255,0.3)]'
                }`}
                placeholder="Type your message..."
                onKeyDown={handleKeyPress}
                onChange={handleInputChange}
                onBlur={() => sendTypingStatus(false)}
              />

              {/* Mic */}
              <div className='absolute right-14 z-10 group'>
                <button
                  onClick={handleMicClick}
                  className={`p-2 rounded-xl transition-all duration-200 ${
                    isRecording 
                      ? 'bg-[#ff6e84] text-white shadow-[0_0_12px_rgba(255,110,132,0.4)]' 
                      : isDarkTheme ? 'hover:bg-[#2c2c2c]' : 'hover:bg-gray-200'
                  }`}
                >
                  <MicIcon color={isRecording ? "#ffffff" : isDarkTheme ? "#767575" : "#999"} />
                </button>
                <span className={`absolute bottom-full left-1/2 transform -translate-x-1/2 mb-2 px-2 py-1 text-[10px] rounded-lg opacity-0 group-hover:opacity-100 transition-opacity whitespace-nowrap pointer-events-none font-medium ${
                  isDarkTheme ? 'bg-[#262626] text-white' : 'bg-gray-800 text-white'
                }`}>
                  {isRecording ? 'Stop' : 'Voice'}
                </span>
              </div>

              {/* Send */}
              <div className='absolute right-3 z-10'>
                <button 
                  onClick={handleSendMessage} 
                  className="p-2.5 rounded-xl gradient-primary text-white glow-primary hover:glow-primary-hover transition-all duration-200 hover:scale-105 active:scale-95"
                >
                  <SendIcon color="#ffffff" />
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
