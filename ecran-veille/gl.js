// Petit socle WebGL 2 partagé par les scènes : programmes, textures de calcul et palette.
const FULLSCREEN = `#version 300 es
void main() { vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2); gl_Position = vec4(p * 2. - 1., 0., 1.); }`;

const HEAD = `#version 300 es
precision highp float; precision highp int; precision highp sampler2D;
uniform vec2 u_res; uniform float u_t; uniform vec3 u_c[5];
`;

const LIB = `
out vec4 o;
float hash(vec2 p) { vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float noise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * f * (f * (f * 6. - 15.) + 10.);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + 1.), f.x), f.y); }
void show(vec3 c) { o = vec4(c + (hash(gl_FragCoord.xy + fract(u_t) * 61.) - .5) / 160., 1.); }
`;

export function createKit(canvas, { detail = 1 } = {}) {
  const gl = canvas.getContext('webgl2', { alpha: false, antialias: false, depth: false, powerPreference: 'high-performance' });
  if (!gl) throw new Error('WebGL 2 indisponible');
  const float32 = Boolean(gl.getExtension('EXT_color_buffer_float'));
  const drawable = float32 || Boolean(gl.getExtension('EXT_color_buffer_half_float'));
  gl.bindVertexArray(gl.createVertexArray());
  let palette = new Float32Array(15);

  function compile(type, source) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error(gl.getShaderInfoLog(shader));
    return shader;
  }

  function program(fragment, vertex = null) {
    const handle = gl.createProgram();
    gl.attachShader(handle, compile(gl.VERTEX_SHADER, vertex ? HEAD + vertex : FULLSCREEN));
    gl.attachShader(handle, compile(gl.FRAGMENT_SHADER, HEAD + LIB + fragment));
    gl.linkProgram(handle);
    if (!gl.getProgramParameter(handle, gl.LINK_STATUS) && !gl.isContextLost()) throw new Error(gl.getProgramInfoLog(handle));
    const uniforms = new Map();
    for (let index = 0; index < gl.getProgramParameter(handle, gl.ACTIVE_UNIFORMS); index++) {
      const { name, type } = gl.getActiveUniform(handle, index);
      uniforms.set(name.replace('[0]', ''), { type, at: gl.getUniformLocation(handle, name) });
    }
    return { handle, uniforms };
  }

  function use({ handle, uniforms }, values, width, height) {
    gl.useProgram(handle);
    let unit = 0;
    for (const [name, value] of Object.entries({ u_res: [width, height], u_c: palette, ...values })) {
      const uniform = uniforms.get(name);
      if (!uniform) continue;
      if (uniform.type === gl.SAMPLER_2D) {
        gl.activeTexture(gl.TEXTURE0 + unit);
        gl.bindTexture(gl.TEXTURE_2D, value);
        gl.uniform1i(uniform.at, unit++);
      } else if (uniform.type === gl.INT) gl.uniform1i(uniform.at, value);
      else if (uniform.type === gl.FLOAT) gl.uniform1f(uniform.at, value);
      else if (uniform.type === gl.FLOAT_VEC2) gl.uniform2fv(uniform.at, value);
      else if (uniform.type === gl.FLOAT_VEC3) gl.uniform3fv(uniform.at, value);
      else if (uniform.type === gl.FLOAT_VEC4) gl.uniform4fv(uniform.at, value);
    }
  }

  function texture(width, height, { full = false, linear = true, repeat = false, data = null } = {}) {
    const handle = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, handle);
    gl.texImage2D(gl.TEXTURE_2D, 0, full ? gl.RGBA32F : gl.RGBA16F, width, height, 0, gl.RGBA, full ? gl.FLOAT : gl.HALF_FLOAT, data);
    const filter = linear && !full ? gl.LINEAR : gl.NEAREST;
    const wrap = repeat ? gl.REPEAT : gl.CLAMP_TO_EDGE;
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrap);
    return handle;
  }

  function target(width, height, options = {}) {
    if (!drawable) throw new Error('textures de calcul indisponibles');
    const handle = texture(width, height, { ...options, full: Boolean(options.full && float32) });
    const frame = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, frame);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, handle, 0);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    return { texture: handle, frame, width, height };
  }

  // Deux textures échangées à chaque pas : on lit l'ancienne pendant qu'on écrit la nouvelle.
  function pair(width, height, options) {
    let read = target(width, height, options);
    let write = target(width, height, options);
    return {
      width, height,
      get texture() { return read.texture; },
      get read() { return read; },
      step(shader, values) {
        draw(shader, values, write);
        [read, write] = [write, read];
      },
      free: () => { release(read); release(write); },
    };
  }

  function release({ texture: handle, frame }) {
    gl.deleteTexture(handle);
    gl.deleteFramebuffer(frame);
  }

  function bind(output) {
    const width = output?.width ?? canvas.width;
    const height = output?.height ?? canvas.height;
    gl.bindFramebuffer(gl.FRAMEBUFFER, output?.frame ?? null);
    gl.viewport(0, 0, width, height);
    return [width, height];
  }

  function draw(shader, values = {}, output = null, additive = false) {
    use(shader, values, ...bind(output));
    if (additive) blend(true);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.disable(gl.BLEND);
  }

  function blend(additive) {
    gl.enable(gl.BLEND);
    if (additive) gl.blendFunc(gl.ONE, gl.ONE);
    else gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
  }

  function points(shader, count, values = {}, output = null, additive = true) {
    use(shader, values, ...bind(output));
    blend(additive);
    gl.drawArrays(gl.POINTS, 0, count);
    gl.disable(gl.BLEND);
  }

  // Un rectangle (deux triangles) par objet, placé par le shader à partir de gl_VertexID.
  function quads(shader, count, values = {}, output = null, additive = true) {
    use(shader, values, ...bind(output));
    blend(additive);
    gl.drawArrays(gl.TRIANGLES, 0, count * 6);
    gl.disable(gl.BLEND);
  }

  function clear(output) {
    bind(output);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
  }

  return {
    gl, detail, program, texture, target, pair, draw, points, quads, clear, release,
    setPalette: (colors) => { palette = new Float32Array(colors.flat()); },
    dispose: () => gl.getExtension('WEBGL_lose_context')?.loseContext(),
  };
}
