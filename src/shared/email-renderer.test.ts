import {
  renderSuccessEmail,
  renderFailureEmail,
  renderCalendarEmail,
  renderReorganizationEmail,
  CalendarEmailData,
} from './email-renderer';
import { ReorganizationNotification, SuccessNotification } from './messages';

const originalPrefix = process.env.EMAIL_SUBJECT_PREFIX;

afterEach(() => {
  if (originalPrefix === undefined) {
    delete process.env.EMAIL_SUBJECT_PREFIX;
  } else {
    process.env.EMAIL_SUBJECT_PREFIX = originalPrefix;
  }
});

describe('renderSuccessEmail', () => {
  const data: SuccessNotification = {
    firestoreDocId: 'doc-abc123',
    fileId: 'file-123',
    fileName: 'invoice.pdf',
    category: '請求書',
    confidence: 0.95,
    reasoning: 'Contains invoice keywords',
    summary: 'line1\nline2',
    destinationFolderId: 'dest-folder-id',
  };

  it('includes the category in the subject', () => {
    expect(renderSuccessEmail(data).subject).toBe(
      '[AutoNyan][請求書] 処理完了: invoice.pdf'
    );
  });

  it('uses the configured prefix when EMAIL_SUBJECT_PREFIX is set', () => {
    process.env.EMAIL_SUBJECT_PREFIX = '[AutoNyan E2E]';
    expect(renderSuccessEmail(data).subject).toBe(
      '[AutoNyan E2E][請求書] 処理完了: invoice.pdf'
    );
  });

  it('keeps the default prefix when EMAIL_SUBJECT_PREFIX is unset or empty', () => {
    delete process.env.EMAIL_SUBJECT_PREFIX;
    expect(renderSuccessEmail(data).subject).toBe(
      '[AutoNyan][請求書] 処理完了: invoice.pdf'
    );
    process.env.EMAIL_SUBJECT_PREFIX = '';
    expect(renderSuccessEmail(data).subject).toBe(
      '[AutoNyan][請求書] 処理完了: invoice.pdf'
    );
  });

  it('falls back to 未分類 when category is null', () => {
    const email = renderSuccessEmail({ ...data, category: null });
    expect(email.subject).toContain('[未分類]');
    expect(email.text).toContain('カテゴリ: 未分類');
  });

  it('shows the destination path for a document filed into a subfolder', () => {
    const email = renderSuccessEmail({
      ...data,
      categoryPath: ['請求書', '取引先A'],
    });
    expect(email.subject).toBe('[AutoNyan][請求書] 処理完了: invoice.pdf');
    expect(email.text).toContain('カテゴリ: 請求書/取引先A\n');
    expect(email.html).toContain('請求書/取引先A');
  });

  it('shows the category name alone for a top-level destination', () => {
    const email = renderSuccessEmail({ ...data, categoryPath: ['請求書'] });
    expect(email.text).toContain('カテゴリ: 請求書\n');
    expect(email.html).not.toContain('請求書/');
  });

  it('links to the file and destination folder in both parts', () => {
    const email = renderSuccessEmail(data);
    expect(email.text).toContain(
      'https://drive.google.com/file/d/file-123/view'
    );
    expect(email.text).toContain(
      'https://drive.google.com/drive/folders/dest-folder-id'
    );
    expect(email.html).toContain(
      'href="https://drive.google.com/file/d/file-123/view"'
    );
    expect(email.html).toContain(
      'href="https://drive.google.com/drive/folders/dest-folder-id"'
    );
  });

  it('renders the confidence as a badge without a warning when high', () => {
    const email = renderSuccessEmail(data);
    expect(email.html).toContain('95%');
    expect(email.html).not.toContain('要確認');
    expect(email.text).not.toContain('要確認');
  });

  it('flags low-confidence results in both parts', () => {
    const email = renderSuccessEmail({ ...data, confidence: 0.4 });
    expect(email.html).toContain('40%（要確認）');
    expect(email.text).toContain('40%（要確認）');
  });

  it('announces a re-classification in the subject and both body parts', () => {
    const email = renderSuccessEmail({
      ...data,
      reclassified: true,
      originalFileName: 'unknown.pdf',
    });
    expect(email.subject).toBe('[AutoNyan][請求書] 再分類完了: invoice.pdf');
    expect(email.text).toContain('再分類しました');
    expect(email.html).toContain('再分類しました');
  });

  it('names the previous file name when a re-classification renamed the file', () => {
    const email = renderSuccessEmail({
      ...data,
      reclassified: true,
      originalFileName: 'unknown.pdf',
    });
    expect(email.text).toContain('元のファイル名: unknown.pdf');
    expect(email.html).toContain('unknown.pdf');
  });

  it('escapes HTML in dynamic values', () => {
    const email = renderSuccessEmail({ ...data, fileName: '<b>x</b>.pdf' });
    expect(email.html).not.toContain('<b>x</b>');
    expect(email.html).toContain('&lt;b&gt;x&lt;/b&gt;.pdf');
  });

  it('converts summary newlines to <br> in the HTML part', () => {
    expect(renderSuccessEmail(data).html).toContain('line1<br>line2');
  });

  it('keeps the full details in the plain-text part', () => {
    const email = renderSuccessEmail(data);
    expect(email.text).toContain(
      'ファイル「invoice.pdf」の処理が完了しました。'
    );
    expect(email.text).toContain('分類理由: Contains invoice keywords');
    expect(email.text).toContain('Firestore ドキュメント ID: doc-abc123');
  });

  it('includes the shared header and auto-sent footer', () => {
    const email = renderSuccessEmail(data);
    expect(email.html).toContain('AutoNyan');
    expect(email.html).toContain('自動送信');
  });

  it('shows the final name and the original name when the file was renamed', () => {
    const email = renderSuccessEmail({
      ...data,
      fileName: '2026-08-01_請求書.pdf',
      originalFileName: 'scan_0012.pdf',
    });
    expect(email.subject).toBe(
      '[AutoNyan][請求書] 処理完了: 2026-08-01_請求書.pdf'
    );
    expect(email.text).toContain(
      'ファイル「2026-08-01_請求書.pdf」の処理が完了しました。'
    );
    expect(email.text).toContain('元のファイル名: scan_0012.pdf');
    expect(email.html).toContain('2026-08-01_請求書.pdf');
    expect(email.html).toContain('元のファイル名');
    expect(email.html).toContain('scan_0012.pdf');
  });

  it('shows a single file name and no rename hint when the name was kept', () => {
    const email = renderSuccessEmail(data);
    expect(email.text).not.toContain('元のファイル名');
    expect(email.html).not.toContain('元のファイル名');
  });
});

describe('renderFailureEmail', () => {
  const data = {
    stageName: 'doc-processor',
    errorMessage: 'Invalid file data',
  };

  it('renders the stage and error message in both parts', () => {
    const email = renderFailureEmail(data);
    expect(email.subject).toContain('ドキュメント処理失敗');
    expect(email.text).toContain('処理ステージ: doc-processor');
    expect(email.text).toContain('エラー内容: Invalid file data');
    expect(email.html).toContain('doc-processor');
    expect(email.html).toContain('Invalid file data');
  });

  it('uses the configured prefix when EMAIL_SUBJECT_PREFIX is set', () => {
    process.env.EMAIL_SUBJECT_PREFIX = '[AutoNyan E2E]';
    expect(renderFailureEmail(data).subject).toBe(
      '[AutoNyan E2E] ドキュメント処理失敗: '
    );
  });

  it('keeps the default prefix when EMAIL_SUBJECT_PREFIX is unset or empty', () => {
    delete process.env.EMAIL_SUBJECT_PREFIX;
    expect(renderFailureEmail(data).subject).toBe(
      '[AutoNyan] ドキュメント処理失敗: '
    );
    process.env.EMAIL_SUBJECT_PREFIX = '';
    expect(renderFailureEmail(data).subject).toBe(
      '[AutoNyan] ドキュメント処理失敗: '
    );
  });

  it('links to the file when fileId is present', () => {
    const email = renderFailureEmail({ ...data, fileId: 'file-456' });
    expect(email.text).toContain(
      'https://drive.google.com/file/d/file-456/view'
    );
    expect(email.html).toContain(
      'href="https://drive.google.com/file/d/file-456/view"'
    );
  });

  it('links to the folder when only folderId is present', () => {
    const email = renderFailureEmail({ ...data, folderId: 'folder-789' });
    expect(email.text).toContain(
      'https://drive.google.com/drive/folders/folder-789'
    );
    expect(email.html).toContain(
      'href="https://drive.google.com/drive/folders/folder-789"'
    );
  });

  it('omits link buttons when neither fileId nor folderId is present', () => {
    expect(renderFailureEmail(data).html).not.toContain('<a href');
  });

  it('uses the fileName in the subject when present', () => {
    const email = renderFailureEmail({ ...data, fileName: 'broken.pdf' });
    expect(email.subject).toContain('broken.pdf');
    expect(email.text).toContain('ファイル名: broken.pdf');
  });

  it('escapes HTML in the error message', () => {
    const email = renderFailureEmail({
      ...data,
      errorMessage: '<script>alert(1)</script>',
    });
    expect(email.html).not.toContain('<script>');
    expect(email.html).toContain('&lt;script&gt;');
  });

  it('includes the shared header and auto-sent footer', () => {
    const email = renderFailureEmail(data);
    expect(email.html).toContain('AutoNyan');
    expect(email.html).toContain('自動送信');
  });

  describe('with an event ID', () => {
    const originalProjectId = process.env.PROJECT_ID;

    beforeEach(() => {
      process.env.PROJECT_ID = 'test-project';
      jest
        .spyOn(Date, 'now')
        .mockReturnValue(Date.parse('2026-10-27T12:00:00.000Z'));
    });

    afterEach(() => {
      jest.restoreAllMocks();
      if (originalProjectId === undefined) {
        delete process.env.PROJECT_ID;
      } else {
        process.env.PROJECT_ID = originalProjectId;
      }
    });

    const expectedQuery =
      'labels.event_id="event-123"\ntimestamp>="2026-10-26T12:00:00.000Z"';
    const expectedUrl =
      'https://console.cloud.google.com/logs/query;query=' +
      encodeURIComponent(expectedQuery) +
      '?project=test-project';

    it('renders the event ID row and a link that opens its log entries', () => {
      const email = renderFailureEmail({ ...data, eventId: 'event-123' });

      expect(email.html).toContain('イベント ID');
      expect(email.html).toContain('event-123');
      expect(email.html).toContain(`href="${expectedUrl}"`);
      expect(email.html).toContain('ログを開く');
    });

    it('bounds the query a day before dispatch so the link outlives the default time range', () => {
      expect(expectedUrl).toContain(
        encodeURIComponent('timestamp>="2026-10-26T12:00:00.000Z"')
      );
      expect(
        renderFailureEmail({ ...data, eventId: 'event-123' }).html
      ).toContain('labels.event_id%3D%22event-123%22%0Atimestamp%3E%3D%22');
    });

    it('shows the raw query and the link in the plain-text part', () => {
      const email = renderFailureEmail({ ...data, eventId: 'event-123' });

      expect(email.text).toContain('イベント ID: event-123');
      expect(email.text).toContain(`ログを開く: ${expectedUrl}`);
      expect(email.text).toContain(`ログクエリ:\n${expectedQuery}`);
    });

    it('makes the log button secondary when a file button comes first', () => {
      const email = renderFailureEmail({
        ...data,
        fileId: 'file-456',
        eventId: 'event-123',
      });

      const fileButton = email.html.indexOf('対象ファイルを開く');
      const logButton = email.html.indexOf('ログを開く');
      expect(fileButton).toBeGreaterThan(-1);
      expect(logButton).toBeGreaterThan(fileButton);
    });

    it('omits the row, the link, and the query when no event ID is present', () => {
      const email = renderFailureEmail(data);
      expect(email.html).not.toContain('イベント ID');
      expect(email.html).not.toContain('logs/query');
      expect(email.text).not.toContain('ログクエリ');
    });
  });
});

describe('renderCalendarEmail', () => {
  const data: CalendarEmailData = {
    firestoreDocId: 'doc-abc123',
    fileId: 'file-123',
    fileName: '5月号学級通信.pdf',
    category: '学校',
    registeredEvents: [
      { title: '遠足', date: '2026-05-16', confidence: 0.9 },
      {
        title: '保護者会',
        date: '2026-05-20',
        startTime: '14:00',
        endTime: '15:30',
        location: '体育館',
        confidence: 0.95,
      },
    ],
    droppedEvents: [],
    truncated: false,
  };

  it('should report the registered event count in the subject', () => {
    const email = renderCalendarEmail(data);
    expect(email.subject).toContain('[学校]');
    expect(email.subject).toContain('2件');
    expect(email.subject).toContain('5月号学級通信.pdf');
  });

  it('should list every registered event in one mail', () => {
    const email = renderCalendarEmail(data);
    expect(email.text).toContain('2026-05-16（終日） 遠足');
    expect(email.text).toContain('2026-05-20 14:00〜15:30 保護者会（体育館）');
    expect(email.html).toContain('遠足');
    expect(email.html).toContain('保護者会');
  });

  it('should collapse lunch menus into one summary line after the regular events', () => {
    const email = renderCalendarEmail({
      ...data,
      registeredEvents: [
        {
          kind: 'lunch_menu',
          title: 'ドライカレー、みかん',
          date: '2026-10-01',
          confidence: 0.9,
        },
        ...data.registeredEvents.map((event) => ({
          ...event,
          kind: 'event' as const,
        })),
        {
          kind: 'lunch_menu',
          title: 'さばの塩焼き、みそ汁',
          date: '2026-10-31',
          confidence: 0.9,
        },
        {
          kind: 'lunch_menu',
          title: 'カレー',
          date: '2026-10-31',
          confidence: 0.9,
        },
      ],
    });
    expect(email.subject).toContain('5件');
    expect(email.text).toContain('- 2026-05-16（終日） 遠足');
    expect(email.text).toContain('- 給食献立: 10/1–10/31（2日分）');
    expect(email.text).not.toContain('ドライカレー');
    expect(email.text.indexOf('遠足')).toBeLessThan(
      email.text.indexOf('給食献立')
    );
    expect(email.html).toContain('給食献立: 10/1–10/31（2日分）');
    expect(email.html).not.toContain('さばの塩焼き');
  });

  it('should summarize a single menu day without a range', () => {
    const email = renderCalendarEmail({
      ...data,
      registeredEvents: [
        {
          kind: 'lunch_menu',
          title: 'カレー',
          date: '2026-10-05',
          confidence: 0.9,
        },
      ],
    });
    expect(email.text).toContain('- 給食献立: 10/5（1日分）');
  });

  it('should list a dropped lunch menu individually so it can be checked', () => {
    const email = renderCalendarEmail({
      ...data,
      droppedEvents: [
        {
          kind: 'lunch_menu',
          title: 'カレー、みかん',
          date: '2026-10-05',
          confidence: 0.4,
        },
      ],
    });
    expect(email.text).toContain(
      '- 2026-10-05（終日） カレー、みかん [確信度 40%]'
    );
  });

  it('should list events dropped for low confidence separately', () => {
    const email = renderCalendarEmail({
      ...data,
      droppedEvents: [
        { title: '未確定の行事', date: '2026-05-25', confidence: 0.4 },
      ],
    });
    expect(email.text).toContain('未確定の行事');
    expect(email.text).toContain('40%');
    expect(email.html).toContain('未確定の行事');
  });

  it('should omit the dropped section when nothing was dropped', () => {
    const email = renderCalendarEmail(data);
    expect(email.text).not.toContain('登録しなかった予定');
  });

  it('should warn when the source text was truncated', () => {
    const email = renderCalendarEmail({ ...data, truncated: true });
    expect(email.text).toContain('一部のみを解析');
    expect(email.html).toContain('一部のみを解析');
  });

  it('should escape HTML in event titles', () => {
    const email = renderCalendarEmail({
      ...data,
      registeredEvents: [
        {
          title: '<script>alert(1)</script>',
          date: '2026-05-16',
          confidence: 0.9,
        },
      ],
    });
    expect(email.html).not.toContain('<script>');
    expect(email.html).toContain('&lt;script&gt;');
  });

  it('should apply the configured subject prefix', () => {
    process.env.EMAIL_SUBJECT_PREFIX = '[AutoNyan E2E]';
    expect(renderCalendarEmail(data).subject).toContain('[AutoNyan E2E]');
  });
});

describe('renderReorganizationEmail', () => {
  const data: ReorganizationNotification = {
    folderId: 'changed-folder-id',
    folderPath: ['請求書', '取引先A'],
    items: [
      {
        fileId: 'file-1',
        previousFileName: '20260115_ネコ商会.pdf',
        fileName: '2026-01_ネコ商会.pdf',
      },
      {
        fileId: 'file-2',
        previousFileName: '2026-02_イヌ商事.pdf',
        fileName: '2026-02_イヌ商事.pdf',
        movedToPath: ['請求書', '取引先A', '2026'],
      },
      {
        fileId: 'file-3',
        previousFileName: 'scan<3>.pdf',
        fileName: '2026-03_トリ物産.pdf',
        movedToPath: ['請求書', '取引先A', '2026'],
      },
    ],
    failedCount: 0,
  };

  it('should put the top-level category, the count and the folder path in the subject', () => {
    expect(renderReorganizationEmail(data).subject).toBe(
      '[AutoNyan][請求書] 3件のファイルを整理し直しました: 請求書/取引先A'
    );
  });

  it('should honour the configured subject prefix', () => {
    process.env.EMAIL_SUBJECT_PREFIX = '[AutoNyan-staging]';

    expect(renderReorganizationEmail(data).subject).toMatch(
      /^\[AutoNyan-staging\]\[請求書\]/
    );
  });

  it('should show a rename as the old name and the new one', () => {
    expect(renderReorganizationEmail(data).text).toContain(
      '- 20260115_ネコ商会.pdf → 2026-01_ネコ商会.pdf\n'
    );
  });

  it('should show a move with the unchanged name and the destination path', () => {
    expect(renderReorganizationEmail(data).text).toContain(
      '- 2026-02_イヌ商事.pdf（「請求書/取引先A/2026」へ移動）'
    );
  });

  it('should show a rename and a move together on one line', () => {
    expect(renderReorganizationEmail(data).text).toContain(
      '- scan<3>.pdf → 2026-03_トリ物産.pdf（「請求書/取引先A/2026」へ移動）'
    );
  });

  it('should link to the folder that changed', () => {
    const { text, html } = renderReorganizationEmail(data);
    const url = 'https://drive.google.com/drive/folders/changed-folder-id';

    expect(text).toContain(`フォルダを開く: ${url}`);
    expect(html).toContain(`href="${url}"`);
  });

  it('should escape file names in the HTML body', () => {
    const { html } = renderReorganizationEmail(data);

    expect(html).toContain('scan&lt;3&gt;.pdf');
    expect(html).not.toContain('scan<3>.pdf');
  });

  it('should mention files that could not be changed only when there are any', () => {
    expect(renderReorganizationEmail(data).text).not.toContain(
      '変更できませんでした'
    );

    const withFailures = renderReorganizationEmail({ ...data, failedCount: 2 });

    expect(withFailures.text).toContain(
      '2 件のファイルは変更できませんでした。'
    );
    expect(withFailures.html).toContain(
      '2 件のファイルは変更できませんでした。'
    );
  });
});
