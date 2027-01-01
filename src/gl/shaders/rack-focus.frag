#version 300 es
precision highp float;

uniform sampler2D u_outgoing;
uniform sampler2D u_incoming;
uniform float u_progress;
uniform float u_aspect;
uniform float u_blurStrength;
uniform float u_chromaticAberration;
uniform float u_contrastLoss;
in vec2 v_texCoord;
out vec4 pixel;

// Circular aperture sampled on a sunflower disk. Defocus increases away
// from the edges of the edit. Lateral color grows with image height.
vec4 aperture(sampler2D frame, float amount) {
  vec2 stepSize = vec2(1.0/max(0.01, u_aspect), 1.0) * amount;
  vec2 unit = vec2(1.0, 0.0);
  vec4 sum = vec4(0.0);
  for (int i = 0; i < 17; i++) {
    float h = sqrt((float(i) + 0.5) / 17.0);
    sum += texture(frame, v_texCoord + unit*h*stepSize);
    unit = mat2(-0.73737, 0.67549, -0.67549, -0.73737) * unit;
  }
  vec4 result = sum / 17.0;
  vec2 shift = (v_texCoord - 0.5) * amount * u_chromaticAberration;
  result.r = mix(result.r, texture(frame, v_texCoord + shift).r, 0.075);
  result.b = mix(result.b, texture(frame, v_texCoord - shift).b, 0.075);
  return result;
}

void main() {
  float t = clamp(u_progress, 0.0, 1.0);
  float open = 4.0*t*(1.0-t);
  float radius = u_blurStrength * open * open * 0.12 * min(u_aspect, 1.0);
  float phase = smoothstep(0.32, 0.58, t);
  vec4 src = aperture(u_outgoing, radius);
  vec4 dst = aperture(u_incoming, radius);
  vec4 lens = mix(src, dst, phase);
  vec2 offset = 2.0 * v_texCoord - 1.0;
  float shade = smoothstep(0.15, 1.5, dot(offset,offset)) * 0.82 * open*open;
  float haze = u_contrastLoss * open * 0.55;
  pixel = vec4(mix(lens.rgb, vec3(0.24), haze) * (1.0-shade), lens.a);
}
