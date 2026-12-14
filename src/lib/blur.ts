/**
 * The public picture during a Backstage moment: the camera, heavily blurred and darkened, with a "Backstage" card on
 * top. Drawn from the studio's own preview <video> onto a canvas, so it follows camera flips automatically.
 */
export function makeBlurTrack(video: HTMLVideoElement, untilMs: number): { track: MediaStreamTrack; stop: () => void } {
  const W = 960
  const H = 540
  const canvas = document.createElement('canvas')
  canvas.width = W
  canvas.height = H
  const ctx = canvas.getContext('2d')!

  const draw = () => {
    ctx.fillStyle = '#0c0b0a'
    ctx.fillRect(0, 0, W, H)
    if (video.videoWidth) {
      // cover-fit, with an overscan so the blur doesn't show a hard edge
      const s = Math.max(W / video.videoWidth, H / video.videoHeight) * 1.15
      const w = video.videoWidth * s
      const h = video.videoHeight * s
      ctx.filter = 'blur(28px) brightness(0.5) saturate(0.8)'
      ctx.drawImage(video, (W - w) / 2, (H - h) / 2, w, h)
      ctx.filter = 'none'
    }
    const left = Math.max(0, Math.ceil((untilMs - Date.now()) / 1000))
    ctx.textAlign = 'center'
    ctx.fillStyle = '#c4902a'
    ctx.font = '500 18px "IBM Plex Mono", monospace'
    ctx.fillText('BACKSTAGE · HOLDERS ONLY', W / 2, H / 2 - 40)
    ctx.fillStyle = '#ede6da'
    ctx.font = 'italic 900 64px "Bodoni Moda", serif'
    ctx.fillText(`${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`, W / 2, H / 2 + 36)
  }

  draw()
  const timer = setInterval(draw, 1000 / 15)
  const track = canvas.captureStream(15).getVideoTracks()[0]
  return {
    track,
    stop: () => {
      clearInterval(timer)
      track.stop()
    },
  }
}
