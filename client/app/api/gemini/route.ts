import { NextRequest } from 'next/server'

export async function POST(req: NextRequest) {
  try {
    const apiKey = process.env.GEMINI_API_KEY
    if (!apiKey) {
      return new Response(JSON.stringify({ error: 'Server API key not configured' }), {
        status: 500,
        headers: { 'Content-Type': 'application/json' },
      })
    }

    const { model, prompt, isImageRequest } = (await req.json()) as {
      model?: string
      prompt?: string
      isImageRequest?: boolean
    }

    if (!prompt || typeof prompt !== 'string') {
      return new Response(JSON.stringify({ error: 'Missing prompt' }), {
        status: 400,
        headers: { 'Content-Type': 'application/json' },
      })
    }

    const modelName = model && typeof model === 'string' ? model : (isImageRequest
      ? 'gemini-3.1-flash-image-preview'
      : 'gemini-2.5-flash')

    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
      modelName
    )}:generateContent?key=${encodeURIComponent(apiKey)}`

    const body: Record<string, unknown> = {
      contents: [
        {
          parts: [{ text: prompt }],
        },
      ],
    }

    if (isImageRequest) {
      body.generationConfig = {
        responseModalities: ['TEXT', 'IMAGE'],
      }
    } else {
      body.generationConfig = {
        maxOutputTokens: 800,
        temperature: 0.5,
      }
    }

    const upstream = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
    })

    const data = await upstream.json().catch(() => ({}))

    if (!upstream.ok) {
      const message =
        (data?.error?.message as string | undefined) ||
        `Gemini request failed (${modelName})`
      return new Response(JSON.stringify({ error: { message } }), {
        status: upstream.status,
        headers: { 'Content-Type': 'application/json' },
      })
    }

    // Normalize to the exact Google response shape expected by the client
    const parts: Array<{ text?: string; inlineData?: { data: string; mimeType?: string } }> =
      data?.candidates?.[0]?.content?.parts || []

    const normalized = {
      candidates: [
        {
          content: {
            parts,
          },
        },
      ],
    }

    return new Response(JSON.stringify(normalized), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    })
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unexpected server error'
    return new Response(JSON.stringify({ error: message }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' },
    })
  }
}

