// Whether the browser offers WebGL 2. It can be missing: a blocked driver, some remote desktops. Checked once, before
// three.js tries and throws. Used by TwinPage's StageBoundary and by useIntro, which has nothing to play without it.
let webgl: boolean | undefined
export function hasWebGl(): boolean {
  if (webgl === undefined) {
    const context = document.createElement('canvas').getContext('webgl2')
    webgl = context !== null
    context?.getExtension('WEBGL_lose_context')?.loseContext() // give the slot back
  }
  return webgl
}
