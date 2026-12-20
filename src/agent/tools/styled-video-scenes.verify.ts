import assert from 'node:assert/strict';
import type { AgentContext } from '../context';
import { createStyledVideoScenes } from './styled-video-scenes';

const existingTimeline = { fps: 30, items: [{ id: 'old-project-clip' }] };
const ctx = { getState: () => existingTimeline } as unknown as AgentContext;
const result = await createStyledVideoScenes({
  styleId: 'colored-pencil-atlas',
  durationSeconds: 20,
  scenes: [
    { title: 'Kết nối hai đất nước', caption: 'Bắt đầu bằng một cuộc trò chuyện chân thành.', visualDirection: 'Nét vẽ theo đúng chất liệu riêng của style, chủ thể đang hành động trong cảnh.', narration: 'Tìm hiểu kỹ và cùng nhau chuẩn bị tương lai.', illustration: 'globe', seconds: 5 },
    { title: 'Tìm hiểu thủ tục', caption: 'Kiểm tra giấy tờ và quy định của từng quốc gia.', visualDirection: 'Nét vẽ theo đúng chất liệu riêng của style, chủ thể đang hành động trong cảnh.', narration: 'Tìm hiểu kỹ và cùng nhau chuẩn bị tương lai.', illustration: 'passport', seconds: 5 },
    { title: 'Chuẩn bị hành trình', caption: 'Lên kế hoạch gặp gỡ và thống nhất mục tiêu.', visualDirection: 'Nét vẽ theo đúng chất liệu riêng của style, chủ thể đang hành động trong cảnh.', narration: 'Tìm hiểu kỹ và cùng nhau chuẩn bị tương lai.', illustration: 'airplane', seconds: 5 },
    { title: 'Xây dựng gia đình', caption: 'Cùng hoàn thiện hồ sơ và chuẩn bị cuộc sống chung.', visualDirection: 'Nét vẽ theo đúng chất liệu riêng của style, chủ thể đang hành động trong cảnh.', narration: 'Tìm hiểu kỹ và cùng nhau chuẩn bị tương lai.', illustration: 'rings', seconds: 5 },
  ],
}, ctx) as { ok?: boolean; styleId?: string; scenes?: Array<{ illustration: string; styleId: string }>; durationSeconds?: number };
assert.equal(result.ok, true);
assert.equal(result.styleId, 'colored-pencil-atlas');
assert.equal(result.scenes?.length, 4);
assert.equal(result.durationSeconds, 20);
assert.ok(result.scenes?.every((scene) => scene.styleId === 'colored-pencil-atlas'));
assert.deepEqual(existingTimeline.items, [{ id: 'old-project-clip' }], 'scene planning leaves the existing timeline untouched');

const wrongDuration = await createStyledVideoScenes({
  styleId: 'colored-pencil-atlas',
  durationSeconds: 20,
  scenes: [{ title: 'Tìm hiểu', caption: 'Chuẩn bị thông tin.', visualDirection: 'Nét vẽ theo đúng chất liệu riêng của style, chủ thể đang hành động trong cảnh.', narration: 'Tìm hiểu kỹ và cùng nhau chuẩn bị tương lai.', illustration: 'document', seconds: 5 }],
}, ctx) as { error?: string };
assert.match(wrongDuration.error ?? '', /requested duration is 20s/);

const invalid = await createStyledVideoScenes({ styleId: 'not-a-style', scenes: [] }, ctx) as { error?: string };
assert.match(invalid.error ?? '', /valid styleId/);
console.log('styled video scene-plan checks passed');
