'use client'

import { Suspense } from 'react'
import ChatComponent from './ChatComponent'

export default function ChatPage() {
  return (
    <Suspense fallback={<div className="h-screen bg-[#0e0e0e]" />}>
      <ChatComponent />
    </Suspense>
  )
}
