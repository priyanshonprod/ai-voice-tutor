/**
 * End-to-end test for the tutor session flow.
 * Tests: API → SSE parsing → draw command extraction → voice + visual delivery
 */

// 1. Call the API and collect all parsed step objects
async function testAPI() {
  console.log('=== Testing /api/tutor ===\n')

  const res = await fetch('http://localhost:3000/api/tutor', {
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

  if (!res.ok) {
    console.error('API returned', res.status, await res.text())
    return
  }

  // Read the full SSE stream and accumulate text-delta chunks
  const text = await res.text()
  const sseLines = text.split('\n').filter(l => l.startsWith('data: '))

  console.log(`Received ${sseLines.length} SSE events\n`)

  // Accumulate all text-delta chunks
  let fullText = ''
  for (const line of sseLines) {
    const data = line.slice(6)
    try {
      const event = JSON.parse(data)
      if (event.type === 'text-delta' && event.text) {
        fullText += event.text
      }
    } catch {}
  }

  // Strip code fences
  fullText = fullText.replace(/```json\s*/g, '').replace(/```\s*/g, '')

  console.log('--- Raw accumulated text (first 500 chars) ---')
  console.log(fullText.slice(0, 500))
  console.log('...\n')

  // Extract JSON objects by brace-matching
  const objects = []
  let depth = 0
  let start = -1
  for (let i = 0; i < fullText.length; i++) {
    if (fullText[i] === '{') {
      if (depth === 0) start = i
      depth++
    } else if (fullText[i] === '}') {
      depth--
      if (depth === 0 && start >= 0) {
        try {
          objects.push(JSON.parse(fullText.slice(start, i + 1)))
        } catch {}
        start = -1
      }
    }
  }

  console.log(`Extracted ${objects.length} JSON objects\n`)

  for (const obj of objects) {
    if (obj.type === 'checkpoint') {
      console.log(`CHECKPOINT: "${obj.question}"`)
    } else if (obj.step != null) {
      const drawCount = Array.isArray(obj.draw) ? obj.draw.length : 0
      const drawTypes = Array.isArray(obj.draw) ? obj.draw.map(d => d.type).join(', ') : 'none'
      console.log(`STEP ${obj.step}:`)
      console.log(`  speech: "${(obj.speech || '').slice(0, 80)}..."`)
      console.log(`  draw commands: ${drawCount} [${drawTypes}]`)
      console.log(`  highlight: ${obj.highlight || 'none'}`)

      // Validate draw commands have required fields
      if (Array.isArray(obj.draw)) {
        for (const d of obj.draw) {
          if (d.type === 'text' && !d.content) {
            console.log(`  ⚠ text command missing content!`)
          }
          if (d.type === 'shape' && !d.shape) {
            console.log(`  ⚠ shape command missing shape type!`)
          }
          if ((d.type === 'text' || d.type === 'shape') && d.x == null) {
            console.log(`  ⚠ ${d.type} command missing x coordinate!`)
          }
        }
      }
    } else {
      console.log(`OTHER:`, JSON.stringify(obj).slice(0, 100))
    }
    console.log()
  }

  // 2. Test interrupt API
  console.log('\n=== Testing interrupt mode ===\n')

  const intRes = await fetch('http://localhost:3000/api/tutor', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      mode: 'interrupt',
      topic: 'Circles',
      currentStepIndex: 2,
      totalSteps: 5,
      lastBoardText: 'Center (O); Radius',
      studentQuestion: 'What is the difference between radius and diameter?',
    }),
  })

  if (!intRes.ok) {
    console.error('Interrupt API returned', intRes.status, await intRes.text())
    return
  }

  const intText = await intRes.text()
  let intFullText = ''
  for (const line of intText.split('\n').filter(l => l.startsWith('data: '))) {
    try {
      const event = JSON.parse(line.slice(6))
      if (event.type === 'text-delta' && event.text) intFullText += event.text
    } catch {}
  }
  intFullText = intFullText.replace(/```json\s*/g, '').replace(/```\s*/g, '')

  // Extract interrupt response
  const intObjects = []
  depth = 0; start = -1
  for (let i = 0; i < intFullText.length; i++) {
    if (intFullText[i] === '{') { if (depth === 0) start = i; depth++ }
    else if (intFullText[i] === '}') { depth--; if (depth === 0 && start >= 0) { try { intObjects.push(JSON.parse(intFullText.slice(start, i + 1))) } catch {}; start = -1 } }
  }

  for (const obj of intObjects) {
    console.log('Interrupt response:')
    console.log(`  answer: "${(obj.answer || '').slice(0, 120)}..."`)
    console.log(`  draw commands: ${Array.isArray(obj.draw) ? obj.draw.length : 0}`)
  }

  if (intObjects.length === 0) {
    console.log('  (No structured JSON found, raw text:)')
    console.log(`  "${intFullText.slice(0, 200)}"`)
  }

  console.log('\n=== All tests done ===')
}

testAPI().catch(console.error)
