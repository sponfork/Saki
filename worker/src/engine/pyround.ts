/**
 * Python-compatible number helpers. The TypeScript engine must give the SAME numbers as
 * the Python one (test/parity.test.ts checks this), and the two languages round and
 * print floats a little differently.
 */

/**
 * Like Python's round(x, 2). Both round the exact binary value of x, but on an exact
 * tie (x = 0.125, which binary can store exactly) Python rounds to the even digit (0.12)
 * while toFixed rounds up (0.13). toFixed(100) shows enough exact digits to spot a tie.
 */
export function round2(x: number): number {
  const exact = Math.abs(x).toFixed(100)
  const [whole, frac] = exact.split('.')
  let r: number
  if (frac[2] === '5' && /^0*$/.test(frac.slice(3))) {
    const down = Number(`${whole}.${frac.slice(0, 2)}`)
    const lastDigit = Number(frac[1])
    r = lastDigit % 2 === 0 ? down : Number((down + 0.01).toFixed(2))
    r = x < 0 ? -r : r
  } else {
    r = Number(x.toFixed(2))
  }
  return r === 0 ? 0 : r // Python code adds 0.0 to turn -0.0 into 0.0
}

/** Like Python's round(x) to an integer: ties go to the even number (2.5 -> 2). */
export function roundHalfEven(x: number): number {
  const f = Math.floor(x)
  const diff = x - f
  if (diff === 0.5) return f % 2 === 0 ? f : f + 1
  return Math.round(x)
}

/** Like Python's str() of a float: 2.0 prints "2.0" (JavaScript would print "2"). */
export function pyFloat(x: number): string {
  return Number.isInteger(x) ? x.toFixed(1) : String(x)
}
