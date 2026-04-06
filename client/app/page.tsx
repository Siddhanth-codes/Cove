'use client'

import { useState, useRef, useEffect, useCallback } from 'react'
import { useRouter } from 'next/navigation'
import ChatBackground from '@/components/ChatBackground'
import ContactPalette from '@/components/ContactPalette'
import Logo from '@/components/Logo'

export default function Dashboard() {
    const [roomId, setRoomId] = useState('');
    const [userName, setUserName] = useState('');
    const [selectedAvatar, setSelectedAvatar] = useState(1);
    const [isDarkTheme, setIsDarkTheme] = useState(true);
    const [hasMounted, setHasMounted] = useState(false);
    const [joinStatus, setJoinStatus] = useState('');
    const [previewIndex, setPreviewIndex] = useState(0);
    const [isExiting, setIsExiting] = useState(false);
    const PREVIEW_IMAGES = ['/Inside_1.png', '/Inside_2.png', '/Inside_3.png'];
    const roomIdRef = useRef<HTMLInputElement>(null);
    const joinWsRef = useRef<WebSocket | null>(null);
    const pendingRouteRef = useRef<string | null>(null);
    const router = useRouter();

    const navigateWithTransition = useCallback((url: string) => {
        if (isExiting) return;
        setIsExiting(true);
        pendingRouteRef.current = url;
        setTimeout(() => {
            router.push(url);
        }, 450);
    }, [isExiting, router]);

    const generateRandomRoomId = (): string => {
        const characters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
        let result = '';
        for (let i = 0; i < 8; i++) {
            result += characters.charAt(Math.floor(Math.random() * characters.length));
        }
        return result;
    };

    const handleAvatarSelect = (avatarNum: number) => {
        setSelectedAvatar(avatarNum);
        localStorage.setItem('selectedAvatar', avatarNum.toString());
    };

    const handleUserNameChange = (name: string) => {
        setUserName(name);
        localStorage.setItem('userName', name);
    };

    const handleCreate = () => {
        const randomId = generateRandomRoomId();
        navigateWithTransition(`/chat?roomId=${encodeURIComponent(randomId)}&action=create&avatar=${selectedAvatar}&userName=${encodeURIComponent(userName)}`);
    };

    const handleJoin = () => {
        const id = roomIdRef.current?.value || roomId;
        if (id.trim()) {
            if (joinWsRef.current) {
                joinWsRef.current.close();
                joinWsRef.current = null;
            }

            const ws = new WebSocket("ws://localhost:8080");
            joinWsRef.current = ws;

            ws.onopen = () => {
                ws.send(JSON.stringify({
                    type: "join",
                    payload: {
                        roomId: id.trim(),
                        userName: userName,
                        avatar: selectedAvatar
                    }
                }));
            };

            ws.onmessage = (event) => {
                try {
                    const data = JSON.parse(event.data as string);
                    if (data.type === "room_joined") {
                        setJoinStatus('');
                        ws.close();
                        joinWsRef.current = null;
                        const assignedName = data.userName || userName;
                        const assignedAvatar = data.avatar || selectedAvatar;
                        localStorage.setItem('selectedAvatar', String(assignedAvatar));
                        navigateWithTransition(`/chat?roomId=${encodeURIComponent(id.trim())}&action=join&avatar=${assignedAvatar}&userName=${encodeURIComponent(assignedName)}`);
                    } else if (data.type === "join_request_sent") {
                        setJoinStatus('Join request sent. Waiting for approval...');
                    } else if (data.type === "join_rejected") {
                        setJoinStatus('Not allowed');
                        ws.close();
                        joinWsRef.current = null;
                    } else if (data.type === "error") {
                        setJoinStatus(data.message || 'Unable to join room');
                        ws.close();
                        joinWsRef.current = null;
                    }
                } catch {
                    setJoinStatus('Unexpected response from server');
                }
            };

            ws.onerror = () => {
                setJoinStatus('Connection error. Please try again.');
                ws.close();
                joinWsRef.current = null;
            };
        }
    };

    const toggleTheme = () => {
        const newTheme = !isDarkTheme;
        setIsDarkTheme(newTheme);
        localStorage.setItem('theme', newTheme ? 'dark' : 'light');
    };

    // Hydrate client-only state from localStorage after mount
    useEffect(() => {
        const savedName = localStorage.getItem('userName');
        if (savedName) setUserName(savedName);

        const savedAvatar = localStorage.getItem('selectedAvatar');
        if (savedAvatar) setSelectedAvatar(parseInt(savedAvatar));
        else localStorage.setItem('selectedAvatar', '1');

        const savedTheme = localStorage.getItem('theme');
        setIsDarkTheme(savedTheme ? savedTheme === 'dark' : true);

        setHasMounted(true);
    }, []);

    useEffect(() => {
        return () => {
            if (joinWsRef.current) {
                joinWsRef.current.close();
                joinWsRef.current = null;
            }
        };
    }, []);

    useEffect(() => {
        const interval = setInterval(() => {
            setPreviewIndex(prev => (prev + 1) % 3);
        }, 3000);
        return () => clearInterval(interval);
    }, []);

    // Scroll-reveal via Intersection Observer
    const revealRef = useCallback((node: HTMLElement | null) => {
        if (!node) return;
        const observer = new IntersectionObserver(
            ([entry]) => {
                if (entry.isIntersecting) {
                    node.classList.add('revealed');
                    observer.unobserve(node);
                }
            },
            { threshold: 0.15, rootMargin: '0px 0px -40px 0px' }
        );
        observer.observe(node);
    }, []);

    // Avoid rendering until localStorage is read — prevents theme flash & hydration mismatch
    if (!hasMounted) {
        return <div className="min-h-screen bg-[#0a0a0f]" />;
    }

    return (
		<div
			className={`min-h-screen flex flex-col relative overflow-hidden transition-all duration-500 ${
				isDarkTheme ? 'bg-[#0a0a0f]' : 'bg-[#f8f8fa]'
			} ${isExiting ? 'page-exit' : 'page-enter'}`}
		>
			{isDarkTheme && <ChatBackground />}

			{/* Background FX: radial glow, noise, subtle dots */}
			<div aria-hidden className="pointer-events-none absolute inset-0">
				<div className="absolute left-1/2 top-[20%] -translate-x-1/2 -translate-y-1/2 w-[110vmin] h-[110vmin] rounded-full blur-3xl"
					style={{ background: isDarkTheme
						? 'radial-gradient(closest-side, rgba(124,58,237,0.6) 0%, rgba(124,58,237,0.0) 70%)'
						: 'radial-gradient(closest-side, rgba(237,233,254,0.4) 0%, rgba(237,233,254,0.0) 70%)'
					}} />
				<svg className="absolute inset-0 w-full h-full opacity-[0.03] mix-blend-soft-light"
					xmlns="http://www.w3.org/2000/svg">
					<filter id="noise">
						<feTurbulence type="fractalNoise" baseFrequency="0.8" numOctaves="4" stitchTiles="stitch" />
					</filter>
					<rect width="100%" height="100%" filter="url(#noise)"></rect>
				</svg>
				<div className="absolute inset-0 opacity-[0.05]"
					style={{ backgroundImage: 'radial-gradient(circle at 1px 1px, rgba(255,255,255,0.15) 1px, transparent 0)', backgroundSize: '16px 16px' }} />
			</div>

			{/* Navbar */}
			<header className="fixed top-0 left-0 right-0 z-40">
			<div className={`backdrop-blur-md border-b transition-all duration-300 ${isDarkTheme ? 'bg-black/30 border-white/10' : 'bg-white/80 border-gray-200'}`}>
				<nav className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between">
					<div className="flex items-center gap-2">
						<Logo
						color={isDarkTheme ? '#fcfcfc' : '#0a0a0f'}
						className="h-14 w-auto"
					/>
					</div>
					<ul className={`hidden md:flex items-center gap-8 text-sm ${isDarkTheme ? 'text-gray-300' : 'text-gray-600'}`}>
						<li><a className={`transition ${isDarkTheme ? 'hover:text-white' : 'hover:text-gray-900'}`} href="#features">Features</a></li>
						<li><a className={`transition ${isDarkTheme ? 'hover:text-white' : 'hover:text-gray-900'}`} href="#about">About</a></li>
					</ul>
						<div className="flex items-center gap-3">
							<button
								onClick={() => roomIdRef.current?.focus()}
								className="hidden sm:inline-flex px-4 py-2 rounded-full text-sm font-semibold text-white bg-gradient-to-r from-[#7C3AED] to-[#A855F7] shadow-[0_0_24px_rgba(124,58,237,0.45)] hover:shadow-[0_0_36px_rgba(124,58,237,0.6)] transition-all"
							>
								Enter Room
							</button>
							<ContactPalette isDarkTheme={isDarkTheme} onToggleTheme={toggleTheme} />
						</div>
					</nav>
				</div>
			</header>

			{/* Main */}
			<main className="relative z-10 pt-16">
				{/* Hero */}
				<section className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 pt-12 lg:pt-16">
					<div className="grid lg:grid-cols-2 gap-10 items-center">
						<div>
							<div className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-full text-xs ${isDarkTheme ? 'bg-white/10 border border-white/10 text-gray-200' : 'bg-violet-50 border border-violet-200 text-violet-700'}`}>
								<span className="inline-block w-3 h-3 rounded-full bg-gradient-to-r from-[#7C3AED] to-[#A855F7]" />
								<span>AI-Powered Rooms</span>
							</div>
							<h1 className="mt-5 leading-tight">
								<span className={`block text-5xl sm:text-6xl lg:text-7xl font-extrabold ${isDarkTheme ? 'text-white' : 'text-[#0a0a0f]'}`}>Your Space.</span>
								<span className={`block text-5xl sm:text-6xl lg:text-7xl font-extrabold ${isDarkTheme ? 'text-gray-400' : 'text-gray-600'}`}>Your Conversation.</span>
							</h1>
							<p className={`mt-5 max-w-xl ${isDarkTheme ? 'text-gray-300' : 'text-gray-700'}`}>
								Drop into a room, pick your vibe, and chat — with your crew and an AI that actually listens.
							</p>
						</div>
						<div className="relative">
							<div className={`rounded-2xl p-3 shadow-[0_0_60px_rgba(124,58,237,0.15)] ${isDarkTheme ? 'border border-[#2a2a3a] bg-[#1e1e2e]' : 'bg-white border border-gray-200'}`}>
								<div className={`rounded-xl overflow-hidden ${isDarkTheme ? 'bg-[#0f0f17] border border-[#2a2a3a]' : 'bg-white border border-gray-200'}`}>
									{/* Fake browser frame */}
									<div className={`flex items-center gap-1.5 px-3 py-2 border-b ${isDarkTheme ? 'border-[#2a2a3a] bg-[#15151f]' : 'border-gray-200 bg-gray-50'}`}>
										<span className="w-2.5 h-2.5 rounded-full bg-red-400/70" />
										<span className="w-2.5 h-2.5 rounded-full bg-yellow-400/70" />
										<span className="w-2.5 h-2.5 rounded-full bg-green-400/70" />
									</div>
								<div className="relative overflow-hidden" style={{ aspectRatio: '16/10' }}>
									{PREVIEW_IMAGES.map((src, i) => (
										<img
											key={src}
											src={src}
											alt={`COVE preview ${i + 1}`}
											className="absolute inset-0 w-full h-full object-cover floating-preview transition-opacity duration-700 ease-in-out"
											style={{ opacity: previewIndex === i ? 1 : 0 }}
										/>
									))}
									{/* Dot indicators */}
									<div className="absolute bottom-2 left-1/2 -translate-x-1/2 flex gap-1.5 z-10">
										{PREVIEW_IMAGES.map((_, i) => (
											<button
												key={i}
												onClick={() => setPreviewIndex(i)}
												className={`w-1.5 h-1.5 rounded-full transition-all duration-300 ${
													previewIndex === i ? 'bg-white scale-125' : 'bg-white/40'
												}`}
											/>
										))}
									</div>
								</div>
								</div>
							</div>
						</div>
					</div>
				</section>

				{/* Onboarding Card */}
				<section className="mx-auto max-w-5xl px-4 sm:px-6 lg:px-8 mt-12 lg:mt-16 pb-16">
					<div
						className={`rounded-2xl p-6 md:p-8 backdrop-blur-xl ${isDarkTheme ? 'border border-white/10 bg-white/5' : 'bg-white border border-gray-200'}`}
						onClick={(e) => e.stopPropagation()}
					>
						{/* Avatar row */}
						<div className="mb-6">
							<div className="flex items-center justify-between mb-3">
								<label className={`block text-[11px] font-semibold tracking-[0.2em] ${isDarkTheme ? 'text-gray-400' : 'text-gray-700'}`}>
									PICK YOUR AVATAR
								</label>
							</div>
							<div className="flex gap-3 overflow-x-auto pb-2 scroll-smooth [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
								{Array.from({ length: 20 }, (_, i) => i + 1).map((num) => (
									<button
										key={num}
										onClick={() => handleAvatarSelect(num)}
										className={`relative shrink-0 w-14 h-14 rounded-full p-0.5 transition-transform duration-200 ${
											selectedAvatar === num ? 'scale-105' : 'hover:scale-105'
										}`}
									>
										<div className={`absolute inset-0 rounded-full ${selectedAvatar === num ? 'ring-2 ring-transparent' : ''}`}
											style={selectedAvatar === num ? { background: 'conic-gradient(from 180deg at 50% 50%, #7C3AED, #A855F7, #7C3AED)' } : {}} />
										<div className={`relative w-full h-full rounded-full overflow-hidden ${isDarkTheme ? 'bg-[#1e1e2e] border' : 'bg-white border'} ${selectedAvatar === num ? 'border-transparent' : isDarkTheme ? 'border-[#2a2a3a]' : 'border-gray-200'}`}>
											<img src={`/${num}.png`} alt={`Avatar ${num}`} className="w-full h-full object-contain rounded-full" />
										</div>
									</button>
								))}
							</div>
						</div>

						{/* Name input */}
						<div className="mb-6">
							<label className={`block text-[11px] font-semibold tracking-[0.2em] mb-2 ${isDarkTheme ? 'text-gray-400' : 'text-gray-700'}`}>YOUR NAME</label>
							<input
								type="text"
								value={userName}
								onChange={(e) => handleUserNameChange(e.target.value)}
								className={`w-full px-4 py-3.5 rounded-xl focus:outline-none transition-all ${isDarkTheme ? 'bg-[#1e1e2e] text-white placeholder:text-gray-400 border border-[#2a2a3a] focus:border-[#7C3AED] focus:ring-2 focus:ring-[#7C3AED]/40' : 'bg-white text-gray-900 placeholder:text-gray-500 border border-gray-300 focus:border-[#7C3AED] focus:ring-2 focus:ring-[#7C3AED]/30'}`}
								placeholder="What should we call you?"
							/>
						</div>

						{/* Room actions */}
						<div>
							<label className="sr-only">Room ID</label>
							<div className="flex flex-col md:flex-row gap-3 items-stretch md:items-center">
								<input
									ref={roomIdRef}
									type="text"
									value={roomId}
									onChange={(e) => setRoomId(e.target.value)}
									className={`w-full px-4 py-3.5 rounded-xl focus:outline-none transition-all ${isDarkTheme ? 'bg-[#1e1e2e] text-white placeholder:text-gray-400 border border-[#2a2a3a] focus:border-[#7C3AED] focus:ring-2 focus:ring-[#7C3AED]/40' : 'bg-white text-gray-900 placeholder:text-gray-500 border border-gray-300 focus:border-[#7C3AED] focus:ring-2 focus:ring-[#7C3AED]/30'}`}
									placeholder="Enter a Room ID to join..."
									onKeyDown={(e) => {
										if (e.key === 'Enter') handleJoin();
									}}
								/>
								<div className="flex gap-3">
									<button
										onClick={handleCreate}
										className="relative inline-flex px-5 py-3 rounded-xl text-sm font-semibold text-white bg-gradient-to-r from-[#7C3AED] to-[#A855F7] shadow-[0_0_24px_rgba(124,58,237,0.35)] hover:shadow-[0_0_36px_rgba(124,58,237,0.5)] transition-all overflow-hidden"
									>
										<span className="relative z-10">Create Room</span>
										<span className="absolute inset-0 -translate-x-full hover:translate-x-0 transition-transform duration-500 bg-gradient-to-r from-white/10 to-transparent" />
									</button>
									<button
										onClick={handleJoin}
										className={`px-5 py-3 rounded-xl text-sm font-semibold transition ${isDarkTheme ? 'border border-[#7C3AED] text-[#A78BFA] hover:bg-[#7C3AED]/10' : 'border border-[#7C3AED] text-[#6D28D9] hover:bg-[#7C3AED]/10'}`}
									>
										Join
									</button>
								</div>
							</div>
							{joinStatus && (
								<div className={`mt-3 text-sm px-4 py-2.5 rounded-xl ${isDarkTheme ? 'bg-[#1e1e2e] text-gray-300 border border-[#2a2a3a]' : 'bg-white text-gray-700 border border-gray-300'}`}>
									{joinStatus}
								</div>
							)}
						</div>
					</div>
				</section>

				{/* Features Section */}
				<section id="features" className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 py-12">
					<div ref={revealRef} className="text-center mb-8 reveal-fade">
						<h2 className={`text-3xl sm:text-4xl font-extrabold ${isDarkTheme ? 'text-white' : 'text-[#0a0a0f]'}`}>Everything You Need</h2>
						<p className={`${isDarkTheme ? 'text-gray-300' : 'text-gray-700'} mt-2`}>No accounts. No friction. Just chat.</p>
					</div>
					<div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
						{[
							{ title: 'No Sign Up Required', icon: 'zap', desc: 'Jump in. No forms.' },
							{ title: 'Instant Room Creation', icon: 'plus', desc: 'Create in a click.' },
							{ title: 'Gemini AI Text', icon: 'sparkles', desc: 'Smarter replies.' },
							{ title: 'Photo Sharing', icon: 'image', desc: 'Share moments.' },
							{ title: 'Voice Calls', icon: 'phone', desc: 'Talk freely.' },
							{ title: 'Video Calls', icon: 'video', desc: 'See each other.' },
							{ title: 'Voice Notes', icon: 'mic', desc: 'Drop quick audio.' },
							{ title: 'Multi-user Rooms', icon: 'users', desc: 'Chat together.' }
						].map((f, idx) => (
							<div
								key={idx}
								ref={revealRef}
								className={`feature-card reveal-up rounded-2xl p-4 border transition-all duration-300 ${isDarkTheme ? 'bg-white/5 border-white/10 hover:bg-white/[0.08] hover:border-[#7C3AED]/40 hover:shadow-[0_0_20px_rgba(124,58,237,0.15)]' : 'bg-white border-gray-200 hover:border-[#7C3AED]/40 hover:shadow-[0_4px_20px_rgba(124,58,237,0.1)]'} backdrop-blur cursor-default`}
								style={{ transitionDelay: `${idx * 80}ms` } as React.CSSProperties}
							>
								<div className="flex items-start gap-3">
									<div className="feature-icon w-9 h-9 rounded-xl grid place-items-center bg-gradient-to-br from-[#7C3AED]/20 to-[#A855F7]/20 text-[#A78BFA] transition-transform duration-300">
										{f.icon === 'zap' && <span className="text-lg">⚡</span>}
										{f.icon === 'plus' && <span className="text-lg">＋</span>}
										{f.icon === 'sparkles' && <span className="text-lg">✦</span>}
										{f.icon === 'image' && <span className="text-lg">🖼️</span>}
										{f.icon === 'phone' && <span className="text-lg">📞</span>}
										{f.icon === 'video' && <span className="text-lg">🎥</span>}
										{f.icon === 'mic' && <span className="text-lg">🎙️</span>}
										{f.icon === 'users' && <span className="text-lg">👥</span>}
									</div>
									<div>
										<div className={`font-semibold ${isDarkTheme ? 'text-white' : 'text-gray-900'}`}>{f.title}</div>
										<div className={`${isDarkTheme ? 'text-gray-400' : 'text-gray-700'} text-sm`}>{f.desc}</div>
									</div>
								</div>
							</div>
						))}
					</div>
				</section>

				{/* About Section */}
				<section id="about" className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 py-12">
					<div className="max-w-2xl mx-auto">
						<div
							ref={revealRef}
							className={`about-card reveal-up rounded-2xl p-6 border transition-all duration-500 ${isDarkTheme ? 'bg-white/5 border-white/10 hover:border-[#7C3AED]/30 hover:shadow-[0_0_30px_rgba(124,58,237,0.1)]' : 'bg-white border-gray-200 hover:border-[#7C3AED]/30 hover:shadow-[0_4px_30px_rgba(124,58,237,0.08)]'} backdrop-blur`}
						>
							<h3 className={`text-2xl font-extrabold mb-3 ${isDarkTheme ? 'text-white' : 'text-[#0a0a0f]'}`}>What is Cove?</h3>
							<p className={`${isDarkTheme ? 'text-gray-300' : 'text-gray-700'} leading-relaxed`}>
								Cove is a no sign-up, no login chat platform built for real conversations. 
								Create a room in seconds, share it with your friends, and start chatting instantly. 
								Share photos, send voice notes, hop on a voice or video call — all in one place. 
								Powered by Gemini AI, Cove brings intelligent text generation right into your 
								conversations, so your crew always has something smart to say.
							</p>
							<div className="mt-4 inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-gradient-to-r from-[#7C3AED]/20 to-[#A855F7]/20 text-xs text-[#A78BFA] about-badge">
								Built for humans. Powered by AI.
							</div>
						</div>
					</div>
				</section>
			</main>

			{/* Floating animation keyframes (scoped) */}
			<style>
				{`
					.floating-preview {
						animation: cove-float 6s ease-in-out infinite;
						transform: translateZ(0);
					}
					@keyframes cove-float {
						0%, 100% { transform: translateY(0); }
						50% { transform: translateY(8px); }
					}

					/* Scroll-reveal: fade up */
					.reveal-up {
						opacity: 0;
						transform: translateY(28px);
						transition: opacity 0.6s cubic-bezier(0.22, 1, 0.36, 1),
						            transform 0.6s cubic-bezier(0.22, 1, 0.36, 1);
					}
					.reveal-up.revealed {
						opacity: 1;
						transform: translateY(0);
					}

					/* Scroll-reveal: simple fade */
					.reveal-fade {
						opacity: 0;
						transition: opacity 0.7s cubic-bezier(0.22, 1, 0.36, 1);
					}
					.reveal-fade.revealed {
						opacity: 1;
					}

					/* Feature card hover: icon bounce */
					.feature-card:hover .feature-icon {
						transform: scale(1.15) rotate(-4deg);
					}

					/* About badge shimmer */
					.about-badge {
						position: relative;
						overflow: hidden;
					}
					.about-badge::after {
						content: '';
						position: absolute;
						top: 0;
						left: -100%;
						width: 100%;
						height: 100%;
						background: linear-gradient(90deg, transparent, rgba(168,139,250,0.15), transparent);
						animation: badge-shimmer 3s ease-in-out infinite;
					}
					@keyframes badge-shimmer {
						0% { left: -100%; }
						50% { left: 100%; }
						100% { left: 100%; }
					}
				`}
			</style>
		</div>
    )
}
