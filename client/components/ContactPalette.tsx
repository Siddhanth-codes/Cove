'use client'

import React, { useRef } from 'react'
import {
	motion,
	useMotionValue,
	useSpring,
	useTransform,
} from 'framer-motion'
import { ThemeIcon } from '@/icons/theme'

type ContactPaletteProps = {
	isDarkTheme: boolean
	onToggleTheme: () => void
}

/* ── Dock icon – same spring physics as the portfolio repo ── */
interface DockIconProps {
	mousex: ReturnType<typeof useMotionValue<number>>
	children: React.ReactNode
	className?: string
}

const MAGNIFICATION = 44   // max size in px when cursor is directly over
const BASE_SIZE     = 30   // resting size in px
const DISTANCE      = 90   // influence radius in px

function DockIcon({ mousex, children, className = '' }: DockIconProps) {
	const ref = useRef<HTMLDivElement>(null)

	const distanceCalc = useTransform(mousex, (val: number) => {
		const bounds = ref.current?.getBoundingClientRect() ?? { x: 0, width: 0 }
		return val - bounds.x - bounds.width / 2
	})

	const widthSync = useTransform(
		distanceCalc,
		[-DISTANCE, 0, DISTANCE],
		[BASE_SIZE, MAGNIFICATION, BASE_SIZE]
	)

	const width = useSpring(widthSync, {
		mass: 0.1,
		stiffness: 150,
		damping: 12,
	})

	return (
		<motion.div
			ref={ref}
			style={{ width, height: width }}
			className={`flex items-center justify-center rounded-full cursor-pointer ${className}`}
		>
			{children}
		</motion.div>
	)
}

/* ── Vertical separator (matches portfolio Separator) ── */
function Sep({ isDarkTheme }: { isDarkTheme: boolean }) {
	return (
		<div className={`w-px h-5 mx-0.5 ${isDarkTheme ? 'bg-white/10' : 'bg-gray-300'}`} />
	)
}

/* ── Main palette ── */
export default function ContactPalette({ isDarkTheme, onToggleTheme }: ContactPaletteProps) {
	const mousex = useMotionValue(Infinity)

	return (
		<motion.div
			onMouseMove={(e) => mousex.set(e.clientX)}
			onMouseLeave={() => mousex.set(Infinity)}
			className={`
				inline-flex items-end gap-1 px-2.5 py-1.5 rounded-2xl border
				backdrop-blur-xl transform-gpu
				${isDarkTheme
					? 'bg-[#0c0c0f]/80 border-white/10 [box-shadow:0_8px_32px_rgba(0,0,0,0.45),inset_0_1px_0_rgba(255,255,255,0.06)]'
					: 'bg-white/80 border-gray-200 [box-shadow:0_8px_32px_rgba(0,0,0,0.08),inset_0_1px_0_rgba(255,255,255,0.9)]'
				}
			`}
		>
			{/* GitHub */}
			<DockIcon mousex={mousex}>
				<a
					href="https://github.com/Siddhanth-codes"
					target="_blank"
					rel="noopener noreferrer"
					className={`flex items-center justify-center w-full h-full rounded-full transition-colors
						${isDarkTheme ? 'text-white/80 hover:text-white hover:bg-white/10' : 'text-gray-600 hover:text-gray-900 hover:bg-gray-100'}
					`}
					title="GitHub"
				>
					<svg viewBox="0 0 24 24" fill="currentColor" className="w-[55%] h-[55%]">
						<path d="M12 2C6.48 2 2 6.58 2 12.26c0 4.52 2.87 8.35 6.84 9.71.5.1.68-.22.68-.48 0-.24-.01-.87-.01-1.71-2.78.62-3.37-1.2-3.37-1.2-.46-1.2-1.12-1.52-1.12-1.52-.92-.64.07-.63.07-.63 1.02.07 1.55 1.07 1.55 1.07.9 1.58 2.36 1.12 2.93.86.09-.67.35-1.12.63-1.38-2.22-.26-4.55-1.14-4.55-5.08 0-1.12.39-2.03 1.03-2.75-.1-.26-.45-1.32.1-2.75 0 0 .85-.28 2.8 1.05.81-.23 1.68-.35 2.55-.35.86 0 1.74.12 2.55.35 1.95-1.33 2.8-1.05 2.8-1.05.55 1.43.2 2.49.1 2.75.64.72 1.03 1.63 1.03 2.75 0 3.96-2.34 4.81-4.57 5.07.36.32.68.95.68 1.92 0 1.38-.01 2.49-.01 2.83 0 .26.18.58.69.48 3.97-1.36 6.84-5.19 6.84-9.71C22 6.58 17.52 2 12 2Z" />
					</svg>
				</a>
			</DockIcon>

			{/* LinkedIn */}
			<DockIcon mousex={mousex}>
				<a
					href="https://www.linkedin.com/in/siddhanth-undefined-45976236b/"
					target="_blank"
					rel="noopener noreferrer"
					className={`flex items-center justify-center w-full h-full rounded-full transition-colors
						${isDarkTheme ? 'text-white/80 hover:text-white hover:bg-white/10' : 'text-gray-600 hover:text-gray-900 hover:bg-gray-100'}
					`}
					title="LinkedIn"
				>
					<svg viewBox="0 0 24 24" fill="currentColor" className="w-[55%] h-[55%]">
						<path d="M20.45 20.45h-3.56v-5.39c0-1.29-.02-2.95-1.8-2.95-1.8 0-2.07 1.4-2.07 2.85v5.49H9.45V9h3.41v1.56h.05c.47-.89 1.62-1.83 3.33-1.83 3.56 0 4.22 2.34 4.22 5.39v6.33ZM5.34 7.44A2.06 2.06 0 1 1 5.33 3.3a2.06 2.06 0 0 1 .01 4.13ZM7.12 20.45H3.56V9h3.56v11.45Z" />
					</svg>
				</a>
			</DockIcon>

			{/* X / Twitter */}
			<DockIcon mousex={mousex}>
				<a
					href="https://x.com/siddiction"
					target="_blank"
					rel="noopener noreferrer"
					className={`flex items-center justify-center w-full h-full rounded-full transition-colors
						${isDarkTheme ? 'text-white/80 hover:text-white hover:bg-white/10' : 'text-gray-600 hover:text-gray-900 hover:bg-gray-100'}
					`}
					title="X / Twitter"
				>
					<svg viewBox="0 0 24 24" fill="currentColor" className="w-[55%] h-[55%]">
						<path d="M18.244 2h3.308l-7.227 8.26 8.487 11.74H16.31l-5.27-6.893L4.9 22H1.59l7.73-8.84L1.2 2h6.85l4.754 6.231L18.244 2Zm-1.16 18.28h1.833L7.01 3.64H5.05l12.034 16.64Z" />
					</svg>
				</a>
			</DockIcon>

			{/* Theme toggle */}
			<DockIcon mousex={mousex}>
				<button
					type="button"
					onClick={onToggleTheme}
					className={`flex items-center justify-center w-full h-full rounded-full transition-colors
						${isDarkTheme ? 'text-white/80 hover:text-white hover:bg-white/10' : 'text-gray-600 hover:text-gray-900 hover:bg-gray-100'}
					`}
					title="Toggle theme"
				>
					<span className="w-[55%] h-[55%] flex items-center justify-center">
						<ThemeIcon size={14} color={isDarkTheme ? '#b6a0ff' : '#6b6b6b'} />
					</span>
				</button>
			</DockIcon>
		</motion.div>
	)
}
