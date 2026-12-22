import { useEffect, useRef, type RefObject } from 'react'

/** Where the pointer is on the card (-1..1 each way), and how to tell the canvas it changed. */
export interface Look { x: number; y: number; wake: () => void }

const STRENGTH = 0.04 // how far the nearest pixels move, as a share of the picture
const ZOOM = 0.94 // show slightly less than the whole picture, so shifted edges never run out

const VERTEX = `
attribute vec2 corner; varying vec2 uv;
void main() { uv = vec2(corner.x, -corner.y) * 0.5 + 0.5; gl_Position = vec4(corner, 0.0, 1.0); }`

// For every pixel: which part of the picture has slid here? Near parts (bright in the depth map)
// slide further. The answer depends on the depth at the place we're looking for, so guess and refine.
const FRAGMENT = `
precision mediump float;
varying vec2 uv; uniform sampler2D art, depth; uniform vec2 look, crop;
void main() {
  vec2 start = (uv - 0.5) * crop + 0.5;
  vec2 p = start;
  for (int i = 0; i < 12; i++) p = mix(p, start - look * (texture2D(depth, p).r - 0.4), 0.6);
  gl_FragColor = texture2D(art, p);
}`

const load = (src: string) => new Promise<HTMLImageElement>((ok, fail) => {
  const img = new Image()
  img.onload = () => ok(img)
  img.onerror = fail
  img.src = src
})

/**
 * The portrait drawn by the graphics chip, using a depth map (<slug>.depth.jpg,
 * from scripts/make_depth_maps.py) to move near parts more than far ones. Sits on top of the normal portrait and stays
 * invisible if WebGL or the depth map is missing, so the plain picture is always the fallback.
 */
export function DepthPortrait({ slug, look }: { slug: string; look: RefObject<Look> }) {
  const ref = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    const canvas = ref.current!
    const target = look.current
    let frame = 0
    let stopped = false
    let context: WebGLRenderingContext | null = null

    const start = async () => {
      // No map for this hero: the site answers with its HTML page, which fails to load as an image.
      const [art, depth] = await Promise.all([load(`/portraits/${slug}.jpg`), load(`/portraits/${slug}.depth.jpg`)])
      const gl = canvas.getContext('webgl')
      if (stopped || !gl) return
      context = gl
      const scale = Math.min(window.devicePixelRatio, 2)
      canvas.width = canvas.clientWidth * scale
      canvas.height = canvas.clientHeight * scale
      gl.viewport(0, 0, canvas.width, canvas.height)

      const program = gl.createProgram()
      for (const [type, source] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, FRAGMENT]] as const) {
        const shader = gl.createShader(type)!
        gl.shaderSource(shader, source)
        gl.compileShader(shader)
        gl.attachShader(program, shader)
      }
      gl.linkProgram(program)
      if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program) ?? 'shader failed')
      gl.useProgram(program)

      // Two triangles covering the whole canvas.
      gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer())
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW)
      const corner = gl.getAttribLocation(program, 'corner')
      gl.enableVertexAttribArray(corner)
      gl.vertexAttribPointer(corner, 2, gl.FLOAT, false, 0, 0)

      ;[art, depth].forEach((img, i) => {
        gl.activeTexture(gl.TEXTURE0 + i)
        gl.bindTexture(gl.TEXTURE_2D, gl.createTexture())
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, img)
        for (const wrap of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, wrap, gl.CLAMP_TO_EDGE)
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
      })
      gl.uniform1i(gl.getUniformLocation(program, 'art'), 0)
      gl.uniform1i(gl.getUniformLocation(program, 'depth'), 1)
      // Same crop as object-fit: cover.
      const shape = canvas.width / canvas.height
      gl.uniform2f(gl.getUniformLocation(program, 'crop'), ZOOM * Math.min(1, shape), ZOOM * Math.min(1, 1 / shape))
      const lookAt = gl.getUniformLocation(program, 'look')

      // Ease towards the pointer, and stop drawing once we arrive: an idle card costs nothing.
      let x = 0
      let y = 0
      const draw = () => {
        x += (target.x - x) * 0.18
        y += (target.y - y) * 0.18
        gl.uniform2f(lookAt, x * STRENGTH, y * STRENGTH)
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
        frame = Math.hypot(target.x - x, target.y - y) > 0.002 ? requestAnimationFrame(draw) : 0
      }
      target.wake = () => { if (!frame) frame = requestAnimationFrame(draw) }
      draw()
      canvas.style.opacity = '1'
    }
    start().catch((e) => console.warn('Depth portrait unavailable, showing the plain one.', e))

    return () => { stopped = true; cancelAnimationFrame(frame); target.wake = () => {}; context?.getExtension('WEBGL_lose_context')?.loseContext() } // browsers allow only ~16 at once
  }, [slug, look])

  return <canvas ref={ref} className="card3d-depth" />
}
