/**
 * @file src/features/graph/graphShaders.ts
 * @description WebGL shader sources, program compilation helpers, and cached
 * uniform/attribute resource initialization for the Knowledge Graph GPU pass.
 */

export const NODE_VERT = `
  attribute vec2 a_pos;
  attribute float a_size;
  attribute vec4 a_color;
  attribute float a_glow;
  attribute float a_pinned;
  uniform vec2 u_res;
  uniform vec2 u_cam;
  uniform float u_scale;
  uniform float u_dpr;
  varying vec4 v_color;
  varying float v_glow;
  varying float v_pinned;
  void main() {
    vec2 screen = (a_pos - u_cam) * u_scale + u_res * 0.5;
    vec2 clip = (screen / u_res) * 2.0 - 1.0;
    gl_Position = vec4(clip.x, -clip.y, 0.0, 1.0);
    gl_PointSize = clamp(a_size * u_scale * u_dpr * 2.8, 6.0, 168.0);
    v_color = a_color;
    v_glow = a_glow;
    v_pinned = a_pinned;
  }
`;

export const NODE_FRAG = `
  precision mediump float;
  varying vec4 v_color;
  varying float v_glow;
  varying float v_pinned;
  void main() {
    vec2 p = gl_PointCoord - vec2(0.5);
    float d = length(p);
    if (d > 0.5) discard;

    float halo = smoothstep(0.5, 0.14, d) * (0.10 + 0.34 * v_glow);
    float core = 1.0 - smoothstep(0.22, 0.255, d);
    float ringBoost = max(v_glow, v_pinned * 0.92);
    float ring = smoothstep(0.295, 0.32, d) * (1.0 - smoothstep(0.35, 0.38, d)) * ringBoost * 0.95;
    float innerDot = (1.0 - smoothstep(0.06, 0.095, d)) * v_pinned * 0.88;

    float alpha = clamp((halo + core + ring) * v_color.a, 0.0, 1.0);
    vec3 rgb = mix(v_color.rgb, vec3(1.0), ring * 0.58 + core * 0.16 * v_glow + innerDot * 0.85);
    gl_FragColor = vec4(rgb, alpha);
  }
`;

export const PULSE_VERT = `
  attribute vec2 a_pos;
  attribute float a_size;
  attribute vec4 a_color;
  uniform vec2 u_res;
  uniform vec2 u_cam;
  uniform float u_scale;
  uniform float u_dpr;
  varying vec4 v_color;
  void main() {
    vec2 screen = (a_pos - u_cam) * u_scale + u_res * 0.5;
    vec2 clip = (screen / u_res) * 2.0 - 1.0;
    gl_Position = vec4(clip.x, -clip.y, 0.0, 1.0);
    gl_PointSize = clamp(a_size * u_scale * u_dpr * 2.2, 3.0, 42.0);
    v_color = a_color;
  }
`;

export const PULSE_FRAG = `
  precision mediump float;
  varying vec4 v_color;
  void main() {
    vec2 p = gl_PointCoord - vec2(0.5);
    float d = length(p);
    if (d > 0.5) discard;
    float glow = smoothstep(0.5, 0.0, d);
    float core = 1.0 - smoothstep(0.14, 0.28, d);
    vec3 rgb = mix(v_color.rgb, vec3(1.0), core * 0.72);
    gl_FragColor = vec4(rgb, clamp((glow * 0.55 + core * 0.75) * v_color.a, 0.0, 1.0));
  }
`;

export const EDGE_VERT = `
  attribute vec2 a_pos;
  attribute vec4 a_color;
  uniform vec2 u_res;
  uniform vec2 u_cam;
  uniform float u_scale;
  varying vec4 v_color;
  void main() {
    vec2 screen = (a_pos - u_cam) * u_scale + u_res * 0.5;
    vec2 clip = (screen / u_res) * 2.0 - 1.0;
    gl_Position = vec4(clip.x, -clip.y, 0.0, 1.0);
    v_color = a_color;
  }
`;

export const EDGE_FRAG = `
  precision mediump float;
  varying vec4 v_color;
  void main() {
    gl_FragColor = v_color;
  }
`;

export interface GraphGlResources {
  nodeProg: WebGLProgram;
  pulseProg: WebGLProgram;
  edgeProg: WebGLProgram;
  nodePosBuf: WebGLBuffer;
  nodeSizeBuf: WebGLBuffer;
  nodeColBuf: WebGLBuffer;
  nodeGlowBuf: WebGLBuffer;
  nodePinBuf: WebGLBuffer;
  pulsePosBuf: WebGLBuffer;
  pulseSizeBuf: WebGLBuffer;
  pulseColBuf: WebGLBuffer;
  edgePosBuf: WebGLBuffer;
  edgeColBuf: WebGLBuffer;
  uNodeRes: WebGLUniformLocation | null;
  uNodeCam: WebGLUniformLocation | null;
  uNodeScale: WebGLUniformLocation | null;
  uNodeDpr: WebGLUniformLocation | null;
  aNodePos: number;
  aNodeSize: number;
  aNodeCol: number;
  aNodeGlow: number;
  aNodePin: number;
  uPulseRes: WebGLUniformLocation | null;
  uPulseCam: WebGLUniformLocation | null;
  uPulseScale: WebGLUniformLocation | null;
  uPulseDpr: WebGLUniformLocation | null;
  aPulsePos: number;
  aPulseSize: number;
  aPulseCol: number;
  uEdgeRes: WebGLUniformLocation | null;
  uEdgeCam: WebGLUniformLocation | null;
  uEdgeScale: WebGLUniformLocation | null;
  aEdgePos: number;
  aEdgeCol: number;
}

function compileShader(gl: WebGLRenderingContext, type: number, source: string): WebGLShader | null {
  const sh = gl.createShader(type);
  if (!sh) return null;
  gl.shaderSource(sh, source);
  gl.compileShader(sh);
  if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
    gl.deleteShader(sh);
    return null;
  }
  return sh;
}

function createProgram(gl: WebGLRenderingContext, vertSrc: string, fragSrc: string): WebGLProgram | null {
  const vs = compileShader(gl, gl.VERTEX_SHADER, vertSrc);
  const fs = compileShader(gl, gl.FRAGMENT_SHADER, fragSrc);
  if (!vs || !fs) return null;
  const prog = gl.createProgram();
  if (!prog) return null;
  gl.attachShader(prog, vs);
  gl.attachShader(prog, fs);
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
    gl.deleteProgram(prog);
    return null;
  }
  return prog;
}

/** Compile all graph shader programs, allocate reusable buffers, and cache locations. */
export function initGraphGlResources(gl: WebGLRenderingContext): GraphGlResources | null {
  const nodeProg = createProgram(gl, NODE_VERT, NODE_FRAG);
  const pulseProg = createProgram(gl, PULSE_VERT, PULSE_FRAG);
  const edgeProg = createProgram(gl, EDGE_VERT, EDGE_FRAG);
  if (!nodeProg || !pulseProg || !edgeProg) return null;

  const nodePosBuf = gl.createBuffer();
  const nodeSizeBuf = gl.createBuffer();
  const nodeColBuf = gl.createBuffer();
  const nodeGlowBuf = gl.createBuffer();
  const nodePinBuf = gl.createBuffer();
  const pulsePosBuf = gl.createBuffer();
  const pulseSizeBuf = gl.createBuffer();
  const pulseColBuf = gl.createBuffer();
  const edgePosBuf = gl.createBuffer();
  const edgeColBuf = gl.createBuffer();
  if (
    !nodePosBuf || !nodeSizeBuf || !nodeColBuf || !nodeGlowBuf || !nodePinBuf ||
    !pulsePosBuf || !pulseSizeBuf || !pulseColBuf || !edgePosBuf || !edgeColBuf
  ) {
    return null;
  }

  gl.enable(gl.BLEND);
  gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);

  return {
    nodeProg,
    pulseProg,
    edgeProg,
    nodePosBuf,
    nodeSizeBuf,
    nodeColBuf,
    nodeGlowBuf,
    nodePinBuf,
    pulsePosBuf,
    pulseSizeBuf,
    pulseColBuf,
    edgePosBuf,
    edgeColBuf,
    uNodeRes: gl.getUniformLocation(nodeProg, 'u_res'),
    uNodeCam: gl.getUniformLocation(nodeProg, 'u_cam'),
    uNodeScale: gl.getUniformLocation(nodeProg, 'u_scale'),
    uNodeDpr: gl.getUniformLocation(nodeProg, 'u_dpr'),
    aNodePos: gl.getAttribLocation(nodeProg, 'a_pos'),
    aNodeSize: gl.getAttribLocation(nodeProg, 'a_size'),
    aNodeCol: gl.getAttribLocation(nodeProg, 'a_color'),
    aNodeGlow: gl.getAttribLocation(nodeProg, 'a_glow'),
    aNodePin: gl.getAttribLocation(nodeProg, 'a_pinned'),
    uPulseRes: gl.getUniformLocation(pulseProg, 'u_res'),
    uPulseCam: gl.getUniformLocation(pulseProg, 'u_cam'),
    uPulseScale: gl.getUniformLocation(pulseProg, 'u_scale'),
    uPulseDpr: gl.getUniformLocation(pulseProg, 'u_dpr'),
    aPulsePos: gl.getAttribLocation(pulseProg, 'a_pos'),
    aPulseSize: gl.getAttribLocation(pulseProg, 'a_size'),
    aPulseCol: gl.getAttribLocation(pulseProg, 'a_color'),
    uEdgeRes: gl.getUniformLocation(edgeProg, 'u_res'),
    uEdgeCam: gl.getUniformLocation(edgeProg, 'u_cam'),
    uEdgeScale: gl.getUniformLocation(edgeProg, 'u_scale'),
    aEdgePos: gl.getAttribLocation(edgeProg, 'a_pos'),
    aEdgeCol: gl.getAttribLocation(edgeProg, 'a_color'),
  };
}
