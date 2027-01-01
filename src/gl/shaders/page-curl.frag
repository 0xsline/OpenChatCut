#version 300 es
precision highp float;

uniform sampler2D u_outgoing;
uniform sampler2D u_incoming;
uniform float u_progress;
uniform float u_aspect;
uniform float u_radius;
uniform float u_glossiness;
uniform vec3 u_paperTint;
in vec2 v_texCoord;
out vec4 pixel;

// Project a tilted rolling cylinder in coordinates measured in frame heights.
// Its visible arc is unwrapped onto the lifted page, with a moving specular
// strip and an ambient contact shadow on both the page and the new image.
void main() {
  float t = clamp(u_progress, 0.0, 1.0);
  vec2 aspect = vec2(max(u_aspect, 0.01), 1.0);
  vec2 uv = (v_texCoord - 0.5) * aspect;
  vec2 normal = normalize(vec2(1.0, -0.27));
  float radius = max(u_radius, 0.002);
  float reach = dot(0.5 * aspect, abs(normal));
  float span = max(1.7 * aspect.x, reach + 1.5 * radius + 0.02);
  float front = mix(span, -span, t) - 1.12*radius;
  float gap = dot(uv, normal) - front;
  float aa = max(fwidth(gap), 0.0001);
  float angle = asin(clamp(gap/radius, 0.0, 1.0));
  vec2 side = (uv + normal * (radius * (3.14159265 - angle) - gap)) / aspect + 0.5;
  vec4 current = texture(u_outgoing, v_texCoord);
  vec4 beneath = texture(u_incoming, v_texCoord);
  vec4 printed = texture(u_outgoing, 1.0-abs(mod(side, 2.0)-1.0));
  float mask = smoothstep(0.0, 0.19, min(t, 1.0-t));
  float castStrength = exp(-abs(gap-radius) / (radius*0.69)) * mask;
  beneath.rgb *= 1.0 - 0.70*castStrength;
  current.rgb *= 1.0 - 0.31 * mask * exp(-abs(gap) / radius);
  float highlight = pow(max(cos(angle - 0.75),0.0), 25.0);
  vec3 paper = mix(u_paperTint, printed.rgb, 0.12);
  paper *= 0.23 + 0.35 * cos(angle);
  paper += highlight * u_glossiness * 0.27;
  vec2 pageBounds = min(side, 1.0-side);
  float back = smoothstep(-aa, aa, min(pageBounds.x, pageBounds.y));
  vec4 rolled = vec4(mix(printed.rgb, paper, back), printed.a);
  vec4 turning = mix(current, rolled, smoothstep(-aa, aa, gap));
  pixel = mix(turning, beneath, smoothstep(radius-aa, radius+aa, gap));
}
