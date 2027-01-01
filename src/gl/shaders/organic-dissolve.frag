#version 300 es
precision highp float;

uniform sampler2D u_outgoing;
uniform sampler2D u_incoming;
uniform float u_progress;
uniform float u_ratio;
uniform float u_time;
uniform float u_glowWidth;
uniform float u_depth;
uniform vec3 u_glowColor;
in vec2 v_texCoord;
out vec4 pixel;

// A moving radial front whose radius is perturbed by crossing wave trains.
void main() {
  vec2 halfSize = 0.5 * vec2(max(u_ratio, 0.01), 1.0);
  vec2 xy = (2.0 * v_texCoord - 1.0) * halfSize;
  float radius = length(xy) / length(halfSize);
  float t = clamp(u_progress, 0.0, 1.0);
  float clock = u_time * 0.8;
  vec2 field = xy * (4.0 + u_depth);
  float ripple = 0.21*sin(dot(field, vec2(1.4,1.1)) + clock)
               + 0.11*cos(dot(field, vec2(-1.1,0.6)) - clock)
               + 0.065*sin(2.7*field.y - 1.6*field.x + clock)
               + 0.018*sin(5.0*field.x + 3.8*field.y - clock);
  float growth = smoothstep(0.09, 0.99, t) * 1.56 - 0.018;
  float boundary = radius * (1.0 + ripple) - growth + 0.02 * sin(clock + 4.3 * field.x);
  float aa = max(0.002, fwidth(boundary));
  float rim = max(0.0001, u_glowWidth);
  float heat = (1.0-smoothstep(0.0, rim+0.4*aa, abs(boundary))) *
    smoothstep(0.0, 0.14, min(t, 1.0-t)) * min(u_glowWidth/aa, 1.0);
  vec4 previous = texture(u_outgoing, v_texCoord);
  vec4 next = texture(u_incoming, v_texCoord);
  vec4 result = mix(next, previous, smoothstep(-aa, aa, boundary));
  result.rgb *= 1.0 - 0.6 * (1.0-smoothstep(0.0, 2.5*rim, abs(boundary))) * smoothstep(0.0, 0.14, min(t, 1.0-t));
  result.rgb += heat * (u_glowColor + 0.8*heat);
  pixel = t <= 0.0 ? previous : t >= 1.0 ? next : result;
}
