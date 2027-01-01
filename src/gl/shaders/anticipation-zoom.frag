#version 300 es
precision highp float;

uniform sampler2D u_outgoing;
uniform sampler2D u_incoming;
uniform float u_progress;
uniform float u_windupAmount;
uniform float u_zoomAmount;
uniform float u_incomingStartScale;
in vec2 v_texCoord;
out vec4 pixel;

// The lens initially backs off, then accelerates across the cut.
// Symmetric offsets in scale space simulate a short shutter interval.
vec4 expose(sampler2D frame, float scale, float shutter) {
  vec2 ray = (v_texCoord - vec2(0.5)) / max(0.05, scale);
  vec4 total = vec4(0.0);
  for (int i = -5; i <= 5; ++i) {
    float phase = float(i) / 5.0;
    vec2 coord = 0.5 + ray * (1.0 + shutter * phase);
    total += texture(frame, coord) * (6.0 - abs(float(i)));
  }
  return total / 36.0;
}

void main() {
  float t = clamp(u_progress, 0.0, 1.0);
  float preload = smoothstep(0.0, 0.32, t) * (1.0 - smoothstep(0.32, 0.51, t));
  float thrust = smoothstep(0.45, 0.79, t);
  float coast = smoothstep(0.50, 0.84, t);
  float blur = smoothstep(0.28, 0.59, t) * (1.0 - smoothstep(0.59, 0.82, t));
  float scale = 1.0 - preload * u_windupAmount + u_zoomAmount * thrust * thrust;
  float cut = smoothstep(0.42, 0.75, t);
  float settle = mix(u_incomingStartScale, 1.0, coast);
  vec4 outgoing = expose(u_outgoing, scale, 0.24 * blur);
  vec4 incoming = expose(u_incoming, settle, 0.12 * blur);
  pixel = mix(outgoing, incoming, cut);
}
