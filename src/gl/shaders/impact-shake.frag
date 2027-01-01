#version 300 es
precision highp float;

uniform sampler2D u_outgoing;
uniform sampler2D u_incoming;
uniform float u_progress;
uniform float u_shakeIntensity;
uniform float u_zoomPunch;
uniform float u_chromaticAmount;
in vec2 v_texCoord;
out vec4 pixel;

// Short pre-impact kick followed by an exponentially damped camera wobble.
void main() {
  float dt = u_progress - 0.5;
  float impulse = exp(-abs(dt) * (dt < 0.0 ? 14.0 : 21.0));
  float gate = smoothstep(0.0, 0.08, min(u_progress, 1.0-u_progress));
  float shock = impulse * gate;
  vec2 wobble = vec2(sin(dt*77.0 + 0.4), cos(dt*113.0 - 0.6));
  float size = max(mix(1.0, u_zoomPunch, shock), 0.2);
  vec2 position = (v_texCoord - 0.5 + shock * u_shakeIntensity * wobble) / size + 0.5;
  vec2 shift = vec2(0.9, 0.4) * shock * u_chromaticAmount;
  vec4 base;
  if (dt < 0.0) {
    base = texture(u_outgoing, position);
    base.r = texture(u_outgoing, position - shift).r;
    base.b = texture(u_outgoing, position + shift).b;
  } else {
    base = texture(u_incoming, position);
    base.r = texture(u_incoming, position - shift).r;
    base.b = texture(u_incoming, position + shift).b;
  }
  pixel = vec4(base.rgb + vec3(0.35 * shock*shock*shock*shock), base.a);
}
