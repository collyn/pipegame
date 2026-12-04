import type { LevelDef } from './logic';

// Coordinates: x = west→east, y = up, z = north→south. Walls: W x=0, E x=size.x, N z=0, S z=size.z.
// Port cells are grid indices (GRID = 0.25 m) on the wall plane; normal points into the room.

/** Hand-made tutorial levels (1–5) and the sandbox. Generated levels live in levels.json (scripts/gen-levels.ts). */
export const HANDMADE: LevelDef[] = [
  {
    id: 1,
    name: 'Phòng kỹ thuật',
    brief: 'Nối đường nước từ van tổng trên tường trái tới bồn rửa. Tủ đồ và cửa ra vào đang chắn lối đi.',
    size: [6, 3, 4.5],
    inlet: { cell: [0, 2, 14], normal: [1, 0, 0] },
    targets: [{ cell: [18, 2, 0], normal: [0, 0, 1], fixture: 'sink' }],
    obstacles: [
      { kind: 'cabinet', box: { min: [0, 0, 0], max: [0.9, 2.0, 0.55] } },
      { kind: 'door', wall: 'N', box: { min: [2.0, 0, 0], max: [3.0, 2.1, 0.08] }, hit: { min: [2.0, 0, 0], max: [3.0, 2.1, 0.35] } },
      { kind: 'panel', wall: 'W', box: { min: [0, 0.4, 2.0], max: [0.22, 1.4, 2.8] } },
    ],
    lights: [
      [2, 2.25],
      [4.5, 2.25],
    ],
    budget: { length: 13, elbows: 7 },
    pressure: { start: 3.0, min: 1.5 },
  },
  {
    id: 2,
    name: 'Hành lang tầng hầm',
    brief: 'Đường cấp nằm sát trần. Đi ống men theo tường, luồn dưới dầm bê tông và tránh cửa sổ, cửa thoát hiểm.',
    size: [9, 3, 3],
    inlet: { cell: [0, 10, 6], normal: [1, 0, 0] },
    targets: [{ cell: [32, 3, 0], normal: [0, 0, 1], fixture: 'tap' }],
    obstacles: [
      { kind: 'beam', box: { min: [3.0, 2.55, 0], max: [3.4, 3.0, 3] } },
      { kind: 'beam', box: { min: [6.6, 2.55, 0], max: [7.0, 3.0, 3] } },
      { kind: 'window', wall: 'N', box: { min: [1.0, 0.9, 0], max: [4.5, 2.3, 0.1] }, hit: { min: [1.0, 0.9, 0], max: [4.5, 2.3, 0.3] } },
      { kind: 'door', wall: 'N', box: { min: [5.4, 0, 0], max: [6.4, 2.1, 0.08] }, hit: { min: [5.4, 0, 0], max: [6.4, 2.1, 0.35] } },
      { kind: 'hosebox', wall: 'S', box: { min: [2.0, 0.8, 2.75], max: [2.8, 1.6, 3.0] } },
      { kind: 'column', box: { min: [8.55, 0, 1.3], max: [9, 3, 1.7] } },
    ],
    lights: [
      [1.8, 1.5],
      [5.0, 1.5],
      [8.0, 1.5],
    ],
    budget: { length: 13, elbows: 6 },
    pressure: { start: 3.0, min: 1.5 },
  },
  {
    id: 3,
    name: 'Phòng giặt',
    brief: 'Áp lực nước yếu! Mỗi mét ống, mỗi co nối và mỗi mét leo cao đều làm tụt áp. Tìm đường ngắn nhất tới vòi máy giặt.',
    size: [5, 2.75, 4],
    inlet: { cell: [3, 2, 16], normal: [0, 0, -1] },
    targets: [{ cell: [16, 4, 0], normal: [0, 0, 1], fixture: 'washer' }],
    obstacles: [
      { kind: 'washer', box: { min: [3.6, 0, 0.05], max: [4.4, 0.85, 0.7] } },
      { kind: 'washer', box: { min: [2.6, 0, 0.05], max: [3.4, 0.85, 0.7] } },
      { kind: 'heater', wall: 'W', box: { min: [0, 1.2, 1.5], max: [0.5, 2.2, 2.3] } },
      { kind: 'shelf', wall: 'E', box: { min: [4.65, 1.4, 2.6], max: [5, 2.0, 3.8] } },
      { kind: 'door', wall: 'E', box: { min: [4.92, 0, 1.2], max: [5, 2.1, 2.2] }, hit: { min: [4.65, 0, 1.2], max: [5, 2.1, 2.2] } },
    ],
    lights: [[2.5, 2]],
    budget: { length: 10, elbows: 6 },
    pressure: { start: 2.6, min: 1.4 },
  },
  {
    id: 5,
    name: 'Nhà vệ sinh chung',
    brief: 'Một đầu nước cấp cho ba thiết bị. Nhấn vào giữa một đoạn ống để chèn chạc T rồi kéo nhánh mới ra. Mỗi chạc làm tụt thêm áp lực ở nhánh rẽ.',
    size: [6, 2.75, 4],
    inlet: { cell: [0, 2, 8], normal: [1, 0, 0] },
    targets: [
      { cell: [8, 2, 0], normal: [0, 0, 1], fixture: 'sink', label: 'Lavabo' },
      { cell: [24, 4, 10], normal: [-1, 0, 0], fixture: 'shower', label: 'Vòi sen' },
      { cell: [16, 3, 16], normal: [0, 0, -1], fixture: 'tap', label: 'Vòi xả' },
    ],
    obstacles: [
      { kind: 'mirror', wall: 'N', box: { min: [1.65, 1.25, 0], max: [2.35, 1.95, 0.03] } },
      { kind: 'toilet', box: { min: [3.6, 0, 0], max: [4.1, 0.8, 0.7] } },
      { kind: 'door', wall: 'S', box: { min: [1.0, 0, 3.92], max: [2.0, 2.1, 4] }, hit: { min: [1.0, 0, 3.65], max: [2.0, 2.1, 4] } },
      { kind: 'panel', wall: 'W', box: { min: [0, 1.3, 0.6], max: [0.2, 1.9, 1.2] } },
    ],
    lights: [
      [1.8, 2],
      [4.4, 2],
    ],
    budget: { length: 21, elbows: 11 },
    pressure: { start: 3.0, min: 1.2 },
  },
  {
    id: 4,
    name: 'Thoát nước lavabo',
    mode: 'drain',
    brief: 'Ống thoát chảy nhờ trọng lực: không được đi lên, và mỗi đoạn ngang dài tối đa 2 m thì phải hạ xuống. Dẫn nước thải từ lavabo vào ống đứng.',
    size: [4.5, 2.75, 3],
    inlet: { cell: [4, 4, 1], normal: [0, -1, 0], facing: [0, 0, 1] },
    targets: [{ cell: [17, 1, 6], normal: [0, 0, -1], fixture: 'stack', label: 'Ống đứng' }],
    obstacles: [
      { kind: 'cabinet', box: { min: [4.05, 0, 0], max: [4.5, 0.45, 0.9] } },
      { kind: 'panel', wall: 'W', box: { min: [0, 0.9, 1.0], max: [0.2, 1.6, 1.6] } },
    ],
    lights: [[2.25, 1.5]],
    budget: { length: 6, elbows: 7 },
    pressure: { start: 3.0, min: 0 },
  },
];

export const SANDBOX: LevelDef = {
    id: 0,
    name: 'Xưởng tự do',
    sandbox: true,
    brief: 'Chế độ tự do: không giới hạn, đổi vật liệu ống, đi ống âm tường/sàn/trần và chụp ảnh tác phẩm của bạn.',
    conceal: ['N', 'S', 'W', 'E', 'floor', 'ceil'],
    size: [8, 3, 6],
    inlet: { cell: [0, 2, 12], normal: [1, 0, 0] },
    targets: [
      { cell: [8, 2, 0], normal: [0, 0, 1], fixture: 'sink', label: 'Lavabo' },
      { cell: [20, 4, 0], normal: [0, 0, 1], fixture: 'washer', label: 'Máy giặt' },
      { cell: [32, 4, 16], normal: [-1, 0, 0], fixture: 'shower', label: 'Vòi sen' },
      { cell: [12, 3, 24], normal: [0, 0, -1], fixture: 'tap', label: 'Vòi xả' },
    ],
    obstacles: [
      { kind: 'washer', box: { min: [4.6, 0, 0.05], max: [5.4, 0.85, 0.7] } },
      { kind: 'beam', box: { min: [3.8, 2.6, 0], max: [4.2, 3.0, 6] } },
      { kind: 'heater', wall: 'W', box: { min: [0, 1.3, 1.2], max: [0.5, 2.3, 2.0] } },
      { kind: 'shelf', wall: 'S', box: { min: [5.2, 1.3, 5.65], max: [7.0, 1.9, 6] } },
    ],
    lights: [
      [2, 1.8],
      [6, 1.8],
      [2, 4.2],
      [6, 4.2],
    ],
    budget: { length: 200, elbows: 60 },
    pressure: { start: 4.0, min: 0.8 },
  };
