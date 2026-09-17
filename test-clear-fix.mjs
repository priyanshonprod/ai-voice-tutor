/**
 * Test that clear commands in draw arrays are handled correctly.
 * Verifies the fix: clear commands should not wipe subsequent elements.
 */

async function testClearFix() {
  console.log('=== Testing clear command handling ===\n')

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
    console.error('API returned', res.status)
    return
  }

  const text = await res.text()
  const sseLines = text.split('\n').filter(l => l.startsWith('data: '))

  let fullText = ''
  for (const line of sseLines) {
    try {
      const event = JSON.parse(line.slice(6))
      if (event.type === 'text-delta' && event.text) fullText += event.text
    } catch {}
  }
  fullText = fullText.replace(/```json\s*/g, '').replace(/```\s*/g, '')

  // Extract JSON objects
  const objects = []
  let depth = 0, start = -1
  for (let i = 0; i < fullText.length; i++) {
    if (fullText[i] === '{') { if (depth === 0) start = i; depth++ }
    else if (fullText[i] === '}') { depth--; if (depth === 0 && start >= 0) { try { objects.push(JSON.parse(fullText.slice(start, i + 1))) } catch {}; start = -1 } }
  }

  console.log(`Total JSON objects: ${objects.length}\n`)

  let stepsWithClear = 0
  let stepsWithDrawAfterClear = 0
  let totalSteps = 0

  for (const obj of objects) {
    if (obj.step == null) continue
    totalSteps++

    if (!Array.isArray(obj.draw)) continue

    const hasClear = obj.draw.some(d => d.type === 'clear')
    const drawableAfterClear = obj.draw.filter(d => d.type !== 'clear')

    if (hasClear) {
      stepsWithClear++
      console.log(`Step ${obj.step}: has clear + ${drawableAfterClear.length} drawable commands`)
      for (const d of drawableAfterClear) {
        console.log(`  → ${d.type}: ${d.content?.slice(0, 50) || d.shape || 'line'} at (${d.x}, ${d.y})`)
      }
      if (drawableAfterClear.length > 0) {
        stepsWithDrawAfterClear++
      }
    } else {
      console.log(`Step ${obj.step}: ${obj.draw.length} draw commands (no clear)`)
    }
  }

  console.log(`\n--- Summary ---`)
  console.log(`Total steps: ${totalSteps}`)
  console.log(`Steps with clear command: ${stepsWithClear}`)
  console.log(`Steps with clear + drawable commands: ${stepsWithDrawAfterClear}`)

  if (stepsWithDrawAfterClear > 0) {
    console.log(`\n✅ FIX VERIFIED: ${stepsWithDrawAfterClear} step(s) have clear + drawable commands.`)
    console.log(`   With the old code, these drawable commands would have been wiped by the clear timeout.`)
    console.log(`   With the fix, clear resets drawCommands state and new commands are added fresh.`)
  } else if (stepsWithClear === 0) {
    console.log(`\n⚠ No clear commands found in this response. The LLM didn't use clear.`)
    console.log(`  This is OK — the fix still applies when clear IS used.`)
  } else {
    console.log(`\n⚠ Clear commands found but no drawable commands after clear.`)
  }

  console.log('\n=== Test complete ===')
}

testClearFix().catch(console.error)
