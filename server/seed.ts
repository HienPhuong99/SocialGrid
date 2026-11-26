import type { DatabaseSync } from 'node:sqlite';

/**
 * Seeds realistic Vietnamese business/marketing data matching the SocialGrid.mp4
 * demonstration screens when the database is empty (first run or user reset).
 */
export function seedDatabaseIfEmpty(db: DatabaseSync, force = false): void {
  const existing = db.prepare('SELECT COUNT(*) as count FROM categories').get() as { count: number };
  if (!force && existing.count > 0) {
    return;
  }

  if (force) {
    db.exec(`
      DELETE FROM post_logs;
      DELETE FROM jobs;
      DELETE FROM page_groups;
      DELETE FROM pages;
      DELETE FROM accounts;
      DELETE FROM categories;
      DELETE FROM post_templates;
    `);
  }

  const now = new Date().toISOString();

  // Default settings
  const upsertSetting = db.prepare(
    'INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)'
  );
  upsertSetting.run('executionMode', 'sandbox');
  upsertSetting.run('graphApiVersion', 'v21.0');
  upsertSetting.run('defaultDelaySeconds', '30');
  upsertSetting.run('defaultMaxPostsPerPagePerDay', '10');

  // Step 1: Categories (inspired by frame_05.png & frame_11.png)
  const insertCat = db.prepare(
    'INSERT INTO categories (id, name, description, created_at) VALUES (?, ?, ?, ?)'
  );
  const categories = [
    ['cat-fb-nuoi', 'FB nuôi', 'Nhóm tài khoản quản lý hệ thống Page BĐS & bán hàng', now],
    ['cat-tk-259', 'TK 25.9', 'Danh mục tài khoản triển khai chiến dịch tháng 9', now],
    ['cat-test', 'TEST', 'Danh mục thử nghiệm quy trình quét Page và đăng nhóm', now],
    ['cat-bds', 'Khách hàng BĐS', 'Hệ thống Page dự án Vinhomes & bất động sản', now],
    ['cat-tech', 'Cộng đồng Tech & Tool', 'Hệ thống Page phần mềm, ứng dụng và dịch vụ web', now],
  ];
  for (const row of categories) {
    insertCat.run(...row);
  }

  // Accounts linked to categories
  const insertAcc = db.prepare(`
    INSERT INTO accounts (id, uid, name, category_id, status, mode, access_token, note, last_checked_at, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const accounts = [
    ['acc-1', '10008491997266', 'Trần Minh Quân', 'cat-fb-nuoi', 'live', 'sandbox', '', 'Tài khoản quản trị chính', now, now],
    ['acc-2', '100091237554827', 'Nguyễn Thảo Ly', 'cat-fb-nuoi', 'live', 'sandbox', '', 'Quản lý Page BĐS & Thời trang', now, now],
    ['acc-3', '100077451120388', 'Lê Hoàng Nam', 'cat-tk-259', 'live', 'sandbox', '', 'Chiến dịch Q3 - Phần mềm', now, now],
    ['acc-4', '100065892231044', 'Phạm Gia Huy', 'cat-test', 'live', 'sandbox', '', 'Tài khoản kiểm thử sandbox', now, now],
    ['acc-5', '100051290048192', 'Đặng Thu Hà', 'cat-bds', 'die', 'sandbox', '', 'Cần xác minh lại token', now, now],
  ];
  for (const row of accounts) {
    insertAcc.run(...row);
  }

  // Step 2: Pages (inspired by frame_01.png, frame_18.png, frame_26.png, frame_46.png)
  const insertPage = db.prepare(`
    INSERT INTO pages (
      id, page_id, account_id, name, likes, followers, new_followers, views,
      post_interactions, page_created_at, note, group_scan_progress, group_scan_result,
      last_scanned_at, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const pages = [
    [
      'pg-1', '61576759921317', 'acc-1', 'Phần Mềm Tăng Tương Tác Page',
      184, 312, 19, 474, 88, '07/05/2025 10:22:05', 'Page chủ lực #1', '-', '-', now, now,
    ],
    [
      'pg-2', '61576303516970', 'acc-1', 'Phần Mềm Zalo & Social Automation',
      265, 449, 34, 796, 90, '12/05/2025 14:18:40', 'Page chủ lực #2', '-', '-', now, now,
    ],
    [
      'pg-3', '61558219581829', 'acc-2', 'Cao tầng Cao Xà Lá Nguyễn Trãi',
      92, 148, 8, 320, 41, '18/06/2025 09:05:11', 'Dự án Hà Nội', '-', '-', now, now,
    ],
    [
      'pg-4', '100087505057928', 'acc-2', 'Ly túi sỉ hiệu châu âu',
      412, 620, 27, 1280, 156, '02/03/2025 16:40:00', 'Bán sỉ thời trang', '-', '-', now, now,
    ],
    [
      'pg-5', '100080509662364', 'acc-2', 'Vinhomes Cần Giờ',
      305, 510, 42, 940, 118, '14/04/2025 08:15:30', 'BĐS TP.HCM', '-', '-', now, now,
    ],
    [
      'pg-6', '100077604474853', 'acc-2', 'Mua Gì Cũng Rẻ',
      128, 215, 11, 512, 64, '21/02/2025 11:30:22', 'Kênh tiêu dùng', '-', '-', now, now,
    ],
    [
      'pg-7', '100072892066383', 'acc-3', 'Ly Nguyễn Official',
      78, 134, 6, 260, 29, '09/07/2025 19:10:05', '', '-', '-', now, now,
    ],
    [
      'pg-8', '100070692202083', 'acc-3', 'Vinhomes Sài Gòn Park',
      510, 890, 53, 1840, 214, '05/01/2025 10:00:00', 'Chiến dịch Q3', '-', '-', now, now,
    ],
    [
      'pg-9', '100070645399758', 'acc-4', 'Vinhomes Global Gate Hạ Long Xanh',
      224, 389, 17, 685, 76, '28/04/2025 15:45:10', '', '-', '-', now, now,
    ],
    [
      'pg-10', '1000694768142242', 'acc-4', 'Vinhomes Pearl Bay Nha Trang',
      166, 295, 15, 540, 62, '19/05/2025 13:20:45', '', '-', '-', now, now,
    ],
  ];

  for (const row of pages) {
    insertPage.run(...row);
  }

  // Step 3: Initial joined groups for first 2 pages (exact group names from frame_32.png!)
  const insertGroup = db.prepare(`
    INSERT INTO page_groups (
      id, group_id, page_db_id, name, member_count, privacy, requires_approval, selected_for_post, scanned_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const initialGroups = [
    ['grp-1', '149283746102931', 'pg-1', 'Cộng đồng MMO - Giao lưu - Trao đổi - Chia sẻ', 48200, 'Công khai', 0, 1, now],
    ['grp-2', '149283746102932', 'pg-1', 'Code Tool MMO - Code App Web Theo Yêu Cầu', 21450, 'Công khai', 0, 1, now],
    ['grp-3', '149283746102933', 'pg-1', 'Chợ Handtools Vietnam', 63800, 'Công khai', 1, 1, now],
    ['grp-4', '149283746102934', 'pg-1', 'Code Tools MMO', 15900, 'Riêng tư', 0, 1, now],
    ['grp-5', '149283746102935', 'pg-2', 'Code Tools MMO, Web, App theo yêu cầu', 32100, 'Công khai', 0, 1, now],
    ['grp-6', '149283746102936', 'pg-2', 'Tool MMO - Code Tool MMO - Share Tool FREE', 54700, 'Công khai', 0, 1, now],
    ['grp-7', '149283746102937', 'pg-2', 'TOOL - WEB - APP VIỆT NAM', 29400, 'Công khai', 1, 1, now],
  ];

  for (const row of initialGroups) {
    insertGroup.run(...row);
  }

  // Update scan result for pg-1 and pg-2 so Step 3 shows populated data immediately
  db.prepare(`UPDATE pages SET group_scan_progress = '100%', group_scan_result = 'Đã quét 4 nhóm' WHERE id = 'pg-1'`).run();
  db.prepare(`UPDATE pages SET group_scan_progress = '100%', group_scan_result = 'Đã quét 3 nhóm' WHERE id = 'pg-2'`).run();

  // Post templates for Step 4
  const insertTemplate = db.prepare(`
    INSERT INTO post_templates (id, title, content, media_url, link_url, category_tag, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const templates = [
    [
      'tpl-1',
      'Giới thiệu giải pháp quản lý Page tự động',
      '{Xin chào|Chào anh/chị|Hello} cả nhà! 🚀\n\nBên mình vừa ra mắt bộ giải pháp **SocialGrid** giúp {quản lý hàng loạt Fanpage|đồng bộ chỉ số Page & đăng nhóm tự động} chỉ với 4 bước:\n1. Tạo danh mục phân loại tài khoản\n2. Quét danh sách Page & theo dõi lượt xem, tương tác\n3. Quét toàn bộ hội nhóm đã tham gia theo từng Page\n4. Lên cấu hình đăng bài tự động an toàn, tối ưu thời gian!\n\n{Inbox ngay|Nhắn tin trực tiếp|Bình luận bên dưới} để được hỗ trợ trải nghiệm miễn phí nhé!',
      'https://images.unsplash.com/photo-1460925895917-afdab827c52f?auto=format&fit=crop&w=900&q=80',
      'https://socialgrid.local/demo',
      'Phần mềm',
      now,
      now,
    ],
    [
      'tpl-2',
      'Cập nhật bảng hàng dự án Vinhomes tháng mới',
      '{Cập nhật mới nhất|Tin nóng thị trường} tuần này! 🏡\n\nQuỹ căn đẹp giá tốt nhất tại {Vinhomes Cần Giờ|Vinhomes Sài Gòn Park|Vinhomes Global Gate} đang mở nhận booking với chính sách ưu đãi cực hấp dẫn:\n- Chiết khấu thanh toán sớm lên đến 12%\n- Hỗ trợ lãi suất 0% trong 24 tháng\n- Vị trí trung tâm, pháp lý minh bạch\n\n{Liên hệ ngay|Để lại bình luận} để nhận bảng giá chi tiết từng căn!',
      'https://images.unsplash.com/photo-1560518883-ce09059eeffa?auto=format&fit=crop&w=900&q=80',
      '',
      'Bất động sản',
      now,
      now,
    ],
    [
      'tpl-3',
      'Nhận thiết kế Web / App / Tool tự động theo yêu cầu',
      '{Chào các bạn|Xin chào anh em trong nhóm} 💻\n\nTeam mình chuyên nhận {code web app|xây dựng phần mềm quản lý|phát triển tool tự động hóa} theo đúng quy trình doanh nghiệp:\n✅ Giao diện hiện đại, tốc độ cao\n✅ Bảo hành dài hạn, bàn giao mã nguồn sạch\n✅ Tư vấn kiến trúc miễn phí\n\nAnh chị cần triển khai dự án cứ {nhắn tin trực tiếp|comment nhu cầu} nhé!',
      '',
      '',
      'Dịch vụ Tech',
      now,
      now,
    ],
  ];

  for (const row of templates) {
    insertTemplate.run(...row);
  }
}
