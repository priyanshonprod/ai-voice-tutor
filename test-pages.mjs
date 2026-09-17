// Quick test to verify all tutor pages load
async function test() {
  const pages = [
    'http://localhost:3000/tutor',
    'http://localhost:3000/tutor/session?topic=Circles',
    'http://localhost:3000/api/health',
  ]

  for (const url of pages) {
    try {
      const r = await fetch(url)
      console.log(`${r.status} ${url}`)
    } catch (e) {
      console.log(`ERR  ${url}: ${e.message}`)
    }
  }

  // Test API endpoint
  try {
    const r = await fetch('http://localhost:3000/api/tutor', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        mode: 'narrate',
        topic: 'Circles',
        currentStepIndex: 0,
        totalSteps: 5,
        lastBoardText: '',
      }),
    })
    const text = await r.text()
    const firstLine = text.split('\n')[0]
    console.log(`${r.status} POST /api/tutor → ${firstLine.slice(0, 100)}...`)
  } catch (e) {
    console.log(`ERR  POST /api/tutor: ${e.message}`)
  }
}

test()
