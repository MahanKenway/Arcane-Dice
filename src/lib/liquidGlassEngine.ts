/**
 * TypeScript WebGL engine faithfully adapted from dashersw/liquid-glass-js
 * (https://github.com/dashersw/liquid-glass-js — MIT License).
 *
 * Implements the original SDF rounded-rect / capsule / circle geometry,
 * edge/rim/base refraction normals, corner boost, ripple perturbation,
 * and Gaussian backdrop sampling over an offscreen Canvas/Image texture
 * without html2canvas Tailwind v4 CSS color parsing issues.
 */

export type LiquidGlassShape = 'rounded' | 'pill' | 'circle';

export interface LiquidGlassOptions {
  shape?: LiquidGlassShape;
  borderRadius?: number;
  blurRadius?: number;
  tintOpacity?: number;
  tintColor?: [number, number, number];
  warp?: boolean;
  edgeIntensity?: number;
  rimIntensity?: number;
  baseIntensity?: number;
  edgeDistance?: number;
  rimDistance?: number;
  baseDistance?: number;
  cornerBoost?: number;
  rippleEffect?: number;
}

const VERTEX_SHADER_SOURCE = `
  attribute vec2 a_position;
  attribute vec2 a_texcoord;
  varying vec2 v_texcoord;
  void main() {
    gl_Position = vec4(a_position, 0.0, 1.0);
    v_texcoord = a_texcoord;
  }
`;

const FRAGMENT_SHADER_SOURCE = `
  precision mediump float;
  uniform sampler2D u_image;
  uniform vec2 u_resolution;
  uniform vec2 u_textureSize;
  uniform vec2 u_containerCenter;
  uniform vec2 u_backdropSize;
  uniform float u_blurRadius;
  uniform float u_borderRadius;
  uniform float u_shapeType; // 0.0 = rounded, 1.0 = pill, 2.0 = circle
  uniform float u_warp;
  uniform float u_edgeIntensity;
  uniform float u_rimIntensity;
  uniform float u_baseIntensity;
  uniform float u_edgeDistance;
  uniform float u_rimDistance;
  uniform float u_baseDistance;
  uniform float u_cornerBoost;
  uniform float u_rippleEffect;
  uniform float u_tintOpacity;
  uniform vec3 u_tintColor;
  varying vec2 v_texcoord;

  float roundedRectDistance(vec2 coord, vec2 size, float radius) {
    vec2 center = size * 0.5;
    vec2 pixelCoord = coord * size;
    vec2 toCorner = abs(pixelCoord - center) - (center - radius);
    float outsideCorner = length(max(toCorner, 0.0));
    float insideCorner = min(max(toCorner.x, toCorner.y), 0.0);
    return outsideCorner + insideCorner - radius;
  }

  float circleDistance(vec2 coord, vec2 size, float radius) {
    vec2 pixelCoord = coord * size;
    vec2 centerPixel = size * 0.5;
    return length(pixelCoord - centerPixel) - radius;
  }

  float pillDistance(vec2 coord, vec2 size, float radius) {
    vec2 center = size * 0.5;
    vec2 pixelCoord = coord * size;
    vec2 capsuleStart = vec2(radius, center.y);
    vec2 capsuleEnd = vec2(max(radius, size.x - radius), center.y);
    vec2 capsuleAxis = capsuleEnd - capsuleStart;
    float axisLenSq = dot(capsuleAxis, capsuleAxis);
    if (axisLenSq > 0.001) {
      vec2 toPoint = pixelCoord - capsuleStart;
      float t = clamp(dot(toPoint, capsuleAxis) / axisLenSq, 0.0, 1.0);
      vec2 closest = capsuleStart + t * capsuleAxis;
      return length(pixelCoord - closest) - radius;
    }
    return length(pixelCoord - center) - radius;
  }

  void main() {
    vec2 coord = v_texcoord;
    vec2 safeSize = max(u_resolution, vec2(2.0));
    vec2 safeBackdrop = max(u_backdropSize, vec2(2.0));

    // Map this fragment's viewport coordinate inside the backdrop canvas
    vec2 containerOffset = (coord - 0.5) * safeSize;
    vec2 backdropPixel = u_containerCenter + containerOffset;
    vec2 textureCoord = backdropPixel / safeBackdrop;

    float distFromEdgeShape = 0.0;
    vec2 shapeNormal = vec2(0.0);
    vec2 pixelCoord = coord * safeSize;

    if (u_shapeType > 1.5) {
      distFromEdgeShape = -circleDistance(coord, safeSize, u_borderRadius);
      vec2 delta = pixelCoord - safeSize * 0.5;
      shapeNormal = length(delta) > 0.001 ? normalize(delta) : vec2(0.0, -1.0);
    } else if (u_shapeType > 0.5) {
      distFromEdgeShape = -pillDistance(coord, safeSize, u_borderRadius);
      vec2 capsuleStart = vec2(u_borderRadius, safeSize.y * 0.5);
      vec2 capsuleEnd = vec2(max(u_borderRadius, safeSize.x - u_borderRadius), safeSize.y * 0.5);
      vec2 capsuleAxis = capsuleEnd - capsuleStart;
      float axisLenSq = dot(capsuleAxis, capsuleAxis);
      vec2 closest = safeSize * 0.5;
      if (axisLenSq > 0.001) {
        float t = clamp(dot(pixelCoord - capsuleStart, capsuleAxis) / axisLenSq, 0.0, 1.0);
        closest = capsuleStart + t * capsuleAxis;
      }
      vec2 delta = pixelCoord - closest;
      shapeNormal = length(delta) > 0.001 ? normalize(delta) : vec2(0.0, -1.0);
    } else {
      distFromEdgeShape = -roundedRectDistance(coord, safeSize, u_borderRadius);
      vec2 halfInner = max(safeSize * 0.5 - u_borderRadius, vec2(1.0));
      vec2 rel = pixelCoord - safeSize * 0.5;
      vec2 clamped = clamp(rel, -halfInner, halfInner);
      vec2 delta = rel - clamped;
      shapeNormal = length(delta) > 0.001 ? normalize(delta) : (length(rel) > 0.001 ? normalize(rel) : vec2(0.0, -1.0));
    }

    distFromEdgeShape = max(distFromEdgeShape, 0.0);
    float minDim = min(safeSize.x, safeSize.y);
    float distFromEdge = distFromEdgeShape / minDim;
    float normalizedDistance = distFromEdge * minDim;

    float baseIntensity = 1.0 - exp(-normalizedDistance * u_baseDistance);
    float edgeIntensity = exp(-normalizedDistance * u_edgeDistance);
    float rimIntensity = exp(-normalizedDistance * u_rimDistance);

    float baseComponent = u_warp > 0.5 ? baseIntensity * u_baseIntensity : 0.0;
    float totalIntensity = baseComponent + edgeIntensity * u_edgeIntensity + rimIntensity * u_rimIntensity;
    vec2 baseRefraction = shapeNormal * totalIntensity;

    float cornerProximityX = min(coord.x, 1.0 - coord.x);
    float cornerProximityY = min(coord.y, 1.0 - coord.y);
    float cornerDistance = max(cornerProximityX, cornerProximityY);
    float cornerNormalized = cornerDistance * minDim;
    float cornerBoost = exp(-cornerNormalized * 0.3) * u_cornerBoost;
    vec2 cornerRefraction = shapeNormal * cornerBoost;

    vec2 perpendicular = vec2(-shapeNormal.y, shapeNormal.x);
    float rippleEffect = sin(distFromEdge * 25.0) * u_rippleEffect * rimIntensity;
    vec2 textureRefraction = perpendicular * rippleEffect;

    vec2 totalRefraction = baseRefraction + cornerRefraction + textureRefraction;
    vec2 refractedCoord = clamp(textureCoord + totalRefraction, vec2(0.002), vec2(0.998));

    // Separable-weight 5x5 Gaussian kernel for crisp 60fps performance across multiple HUD panels
    vec4 color = vec4(0.0);
    vec2 texelSize = 1.0 / max(u_textureSize, vec2(1.0));
    float sigma = max(0.75, u_blurRadius * 0.45);
    vec2 blurStep = texelSize * sigma;
    float totalWeight = 0.0;

    for (float i = -3.0; i <= 3.0; i += 1.0) {
      for (float j = -3.0; j <= 3.0; j += 1.0) {
        float d2 = i * i + j * j;
        if (d2 > 10.0) continue;
        float weight = exp(-d2 / (2.0 * sigma * sigma));
        vec2 sampleUv = clamp(refractedCoord + vec2(i, j) * blurStep, vec2(0.002), vec2(0.998));
        color += texture2D(u_image, sampleUv) * weight;
        totalWeight += weight;
      }
    }
    color /= max(totalWeight, 0.0001);

    // Optical specular crest + deep obsidian slate glass tint for legible typography
    float topHighlight = smoothstep(0.18, 0.0, coord.y) * 0.085;
    float edgeHighlight = rimIntensity * 0.14;
    vec3 tinted = mix(color.rgb, u_tintColor, u_tintOpacity);
    tinted += vec3(0.96, 0.90, 0.78) * (topHighlight + edgeHighlight);

    float maskDistance;
    if (u_shapeType > 1.5) {
      maskDistance = circleDistance(coord, safeSize, u_borderRadius);
    } else if (u_shapeType > 0.5) {
      maskDistance = pillDistance(coord, safeSize, u_borderRadius);
    } else {
      maskDistance = roundedRectDistance(coord, safeSize, u_borderRadius);
    }
    float mask = 1.0 - smoothstep(-1.0, 1.0, maskDistance);

    gl_FragColor = vec4(clamp(tinted, 0.0, 1.0), mask);
  }
`;

export class LiquidGlassSurfaceEngine {
  private canvas: HTMLCanvasElement;
  private gl: WebGLRenderingContext | null = null;
  private program: WebGLProgram | null = null;
  private texture: WebGLTexture | null = null;
  private positionBuffer: WebGLBuffer | null = null;
  private texcoordBuffer: WebGLBuffer | null = null;
  private uniforms: Record<string, WebGLUniformLocation | null> = {};
  private disposed = false;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.init();
  }

  private compileShader(gl: WebGLRenderingContext, type: number, source: string): WebGLShader | null {
    const shader = gl.createShader(type);
    if (!shader) return null;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      gl.deleteShader(shader);
      return null;
    }
    return shader;
  }

  private init() {
    const gl = this.canvas.getContext('webgl', {
      alpha: true,
      premultipliedAlpha: false,
      antialias: true,
      preserveDrawingBuffer: false,
    });
    if (!gl) return;

    const vs = this.compileShader(gl, gl.VERTEX_SHADER, VERTEX_SHADER_SOURCE);
    const fs = this.compileShader(gl, gl.FRAGMENT_SHADER, FRAGMENT_SHADER_SOURCE);
    if (!vs || !fs) return;

    const program = gl.createProgram();
    if (!program) return;
    gl.attachShader(program, vs);
    gl.attachShader(program, fs);
    gl.linkProgram(program);
    gl.deleteShader(vs);
    gl.deleteShader(fs);

    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      gl.deleteProgram(program);
      return;
    }

    gl.useProgram(program);

    const positionBuffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, positionBuffer);
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]),
      gl.STATIC_DRAW
    );

    const texcoordBuffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, texcoordBuffer);
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array([0, 1, 1, 1, 0, 0, 0, 0, 1, 1, 1, 0]),
      gl.STATIC_DRAW
    );

    const positionLoc = gl.getAttribLocation(program, 'a_position');
    const texcoordLoc = gl.getAttribLocation(program, 'a_texcoord');

    gl.bindBuffer(gl.ARRAY_BUFFER, positionBuffer);
    gl.enableVertexAttribArray(positionLoc);
    gl.vertexAttribPointer(positionLoc, 2, gl.FLOAT, false, 0, 0);

    gl.bindBuffer(gl.ARRAY_BUFFER, texcoordBuffer);
    gl.enableVertexAttribArray(texcoordLoc);
    gl.vertexAttribPointer(texcoordLoc, 2, gl.FLOAT, false, 0, 0);

    const texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

    // Seed 1x1 dark slate texel so shader is immediately valid before first snapshot
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.RGBA,
      1,
      1,
      0,
      gl.RGBA,
      gl.UNSIGNED_BYTE,
      new Uint8Array([10, 9, 16, 255])
    );

    this.gl = gl;
    this.program = program;
    this.texture = texture;
    this.positionBuffer = positionBuffer;
    this.texcoordBuffer = texcoordBuffer;

    const uniformNames = [
      'u_image',
      'u_resolution',
      'u_textureSize',
      'u_containerCenter',
      'u_backdropSize',
      'u_blurRadius',
      'u_borderRadius',
      'u_shapeType',
      'u_warp',
      'u_edgeIntensity',
      'u_rimIntensity',
      'u_baseIntensity',
      'u_edgeDistance',
      'u_rimDistance',
      'u_baseDistance',
      'u_cornerBoost',
      'u_rippleEffect',
      'u_tintOpacity',
      'u_tintColor',
    ];
    for (const name of uniformNames) {
      this.uniforms[name] = gl.getUniformLocation(program, name);
    }
  }

  public get isReady(): boolean {
    return Boolean(this.gl && !this.gl.isContextLost() && this.program && !this.disposed);
  }

  public reinitialize(): boolean {
    if (this.disposed) return false;
    this.gl = null;
    this.program = null;
    this.texture = null;
    this.positionBuffer = null;
    this.texcoordBuffer = null;
    this.uniforms = {};
    this.init();
    return this.isReady;
  }

  public uploadBackdrop(source: HTMLCanvasElement) {
    if (!this.gl || this.gl.isContextLost() || !this.texture || this.disposed) return;
    if (source.width < 2 || source.height < 2) return;
    const gl = this.gl;
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.texture);
    try {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
    } catch {
      // Ignore transient tainted canvas failures cleanly
    }
  }

  public render(params: {
    width: number;
    height: number;
    centerX: number;
    centerY: number;
    backdropWidth: number;
    backdropHeight: number;
    textureWidth: number;
    textureHeight: number;
    options: LiquidGlassOptions;
  }) {
    if (!this.gl || this.gl.isContextLost() || !this.program || this.disposed) return;
    const gl = this.gl;
    const {
      width,
      height,
      centerX,
      centerY,
      backdropWidth,
      backdropHeight,
      textureWidth,
      textureHeight,
      options,
    } = params;

    if (width < 2 || height < 2) return;
    if (this.canvas.width !== width || this.canvas.height !== height) {
      this.canvas.width = width;
      this.canvas.height = height;
    }

    gl.viewport(0, 0, width, height);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.useProgram(this.program);

    const shape = options.shape ?? 'rounded';
    const shapeType = shape === 'circle' ? 2.0 : shape === 'pill' ? 1.0 : 0.0;
    const borderRadius =
      shape === 'circle'
        ? Math.min(width, height) * 0.5
        : shape === 'pill'
        ? height * 0.5
        : Math.min(options.borderRadius ?? 10, Math.min(width, height) * 0.5);

    gl.uniform1i(this.uniforms.u_image, 0);
    gl.uniform2f(this.uniforms.u_resolution, width, height);
    gl.uniform2f(this.uniforms.u_textureSize, Math.max(2, textureWidth), Math.max(2, textureHeight));
    gl.uniform2f(this.uniforms.u_containerCenter, centerX, centerY);
    gl.uniform2f(this.uniforms.u_backdropSize, Math.max(2, backdropWidth), Math.max(2, backdropHeight));
    gl.uniform1f(this.uniforms.u_blurRadius, options.blurRadius ?? 5.5);
    gl.uniform1f(this.uniforms.u_borderRadius, borderRadius);
    gl.uniform1f(this.uniforms.u_shapeType, shapeType);
    gl.uniform1f(this.uniforms.u_warp, options.warp ? 1.0 : 0.0);
    gl.uniform1f(this.uniforms.u_edgeIntensity, options.edgeIntensity ?? 0.014);
    gl.uniform1f(this.uniforms.u_rimIntensity, options.rimIntensity ?? 0.042);
    gl.uniform1f(this.uniforms.u_baseIntensity, options.baseIntensity ?? 0.008);
    gl.uniform1f(this.uniforms.u_edgeDistance, options.edgeDistance ?? 0.16);
    gl.uniform1f(this.uniforms.u_rimDistance, options.rimDistance ?? 0.72);
    gl.uniform1f(this.uniforms.u_baseDistance, options.baseDistance ?? 0.1);
    gl.uniform1f(this.uniforms.u_cornerBoost, options.cornerBoost ?? 0.018);
    gl.uniform1f(this.uniforms.u_rippleEffect, options.rippleEffect ?? 0.045);
    gl.uniform1f(this.uniforms.u_tintOpacity, options.tintOpacity ?? 0.74);

    const tintColor = options.tintColor ?? [0.047, 0.043, 0.075];
    gl.uniform3f(this.uniforms.u_tintColor, tintColor[0], tintColor[1], tintColor[2]);

    gl.drawArrays(gl.TRIANGLES, 0, 6);
  }

  public dispose() {
    if (this.disposed) return;
    this.disposed = true;
    const gl = this.gl;
    if (!gl) return;
    if (this.texture) gl.deleteTexture(this.texture);
    if (this.positionBuffer) gl.deleteBuffer(this.positionBuffer);
    if (this.texcoordBuffer) gl.deleteBuffer(this.texcoordBuffer);
    if (this.program) gl.deleteProgram(this.program);
    this.gl = null;
    this.program = null;
  }
}
