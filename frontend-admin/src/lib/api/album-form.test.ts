import { describe, expect, it } from 'vitest';
import {
  EMPTY_DRAFT,
  albumFieldsOf,
  audioDraftsOf,
  draftOf,
  trackDraftsOf,
  withCleared,
  withValue,
} from './album-form';
import type { AdminAlbumDetail } from './client';
import { EMPTY_TRACK } from './track-form';

const detail = {
  albumId: 'album-1',
  revision: 3,
  title: 'アルバム',
  releaseDate: '2026-01-01',
  artistDisplayName: 'アーティスト',
  artistSortKey: null,
  description: null,
  descriptionFormat: 'MARKDOWN',
  catalogNumber: 'AB-001',
  isdn: null,
  eventName: 'イベント',
  eventDate: '2026-02-01',
  eventPlace: null,
  eventSpaceNumber: null,
  eventCircleName: null,
  eventNote: null,
  publishedAt: null,
  coverImageKey: 'covers/album-1.png',
  coverImageUrl: 'https://example.com/covers/album-1.png',
  basePrice: { amount: 1500, currency: 'JPY' },
  originalWorkNote: '「○○」より各曲',
  storeLinks: [],
  externalAudios: [],
  tracks: [],
} satisfies AdminAlbumDetail;

describe('編集の入力値', () => {
  it('照会の平らな項目を、要求の入れ子の位置へ写す', () => {
    const draft = draftOf(detail);

    expect(draft['event.name']).toBe('イベント');
    expect(draft['event.date']).toBe('2026-02-01');
    expect(draft['event.place']).toBe('');
  });

  it('未設定は空文字で持ち、null と undefined を混ぜない', () => {
    const draft = draftOf(detail);

    expect(draft.artistSortKey).toBe('');
    expect(draft.description).toBe('');
  });

  it('1つの欄だけを差し替える', () => {
    const draft = withValue(draftOf(detail), 'title', '改題');

    expect(draft.title).toBe('改題');
    expect(draft.catalogNumber).toBe('AB-001');
  });
});

describe('要求への写し取り', () => {
  it('空文字の項目は送らない（未指定として扱わせる）', () => {
    const fields = albumFieldsOf(withValue(draftOf(detail), 'catalogNumber', ''), [], []);

    expect(fields.catalogNumber).toBeUndefined();
    expect(fields.title).toBe('アルバム');
  });

  it('空白だけの項目は送らない', () => {
    const fields = albumFieldsOf(withValue(draftOf(detail), 'title', '   '), [], []);

    expect(fields.title).toBeUndefined();
  });

  it('入力された値は加工せず送る（前後の空白も保つ）', () => {
    const fields = albumFieldsOf(withValue(EMPTY_DRAFT, 'description', '  本文  '), [], []);

    expect(fields.description).toBe('  本文  ');
  });

  it('触っていない項目は、読み込んだ値のまま送り返す（全項目置換で書き換えない）', () => {
    const withSpaces = withValue(draftOf(detail), 'description', ' # 見出し\n\n本文 ');
    const fields = albumFieldsOf(withValue(withSpaces, 'title', '改題'), [], []);

    expect(fields.title).toBe('改題');
    expect(fields.description).toBe(' # 見出し\n\n本文 ');
  });

  it('カバー画像の鍵は欄を持たないが、読み込んだ値を送り返す', () => {
    const fields = albumFieldsOf(draftOf(detail), [], []);

    expect(fields.coverImageKey).toBe('covers/album-1.png');
  });

  it('イベントの項目がどれも空なら、イベントを送らない', () => {
    const fields = albumFieldsOf(EMPTY_DRAFT, [], []);

    expect(fields.event).toBeUndefined();
  });

  it('イベントの項目が1つでも入力されていれば、入れ子を送る（必須の判定はしない）', () => {
    const fields = albumFieldsOf(withValue(EMPTY_DRAFT, 'event.place', '会場'), [], []);

    expect(fields.event).toEqual({
      name: undefined,
      date: undefined,
      place: '会場',
      spaceNumber: undefined,
      circleName: undefined,
      note: undefined,
    });
  });

  it('基準額の項目がどれも空なら、基準額を送らない', () => {
    const fields = albumFieldsOf(EMPTY_DRAFT, [], []);

    expect(fields.basePrice).toBeUndefined();
  });

  it('額は数値へ写して送る', () => {
    const fields = albumFieldsOf(withValue(EMPTY_DRAFT, 'basePrice.amount', '1500'), [], []);

    expect(fields.basePrice).toEqual({ amount: 1500, currency: undefined });
  });

  it('通貨だけが入力されていても入れ子を送る（額の必須はバックエンドが返す）', () => {
    const fields = albumFieldsOf(withValue(EMPTY_DRAFT, 'basePrice.currency', 'USD'), [], []);

    expect(fields.basePrice).toEqual({ amount: undefined, currency: 'USD' });
  });
});

describe('基準額の初期値', () => {
  it('読み込んだ額と通貨を欄へ写す', () => {
    const draft = draftOf(detail);

    expect(draft['basePrice.amount']).toBe('1500');
    expect(draft['basePrice.currency']).toBe('JPY');
  });

  it('額を持たない作品では、どちらの欄も空になる', () => {
    const draft = draftOf({ ...detail, basePrice: null });

    expect(draft['basePrice.amount']).toBe('');
    expect(draft['basePrice.currency']).toBe('');
  });
});

describe('まとまりの解除', () => {
  it('指定した欄をまとめて空へ戻す', () => {
    const cleared = withCleared(draftOf(detail), ['basePrice.amount', 'basePrice.currency']);

    expect(cleared['basePrice.amount']).toBe('');
    expect(cleared['basePrice.currency']).toBe('');
  });

  it('解除した入力は、そのまとまりを送らない（額が決まっていない状態への置換）', () => {
    const cleared = withCleared(draftOf(detail), ['basePrice.amount', 'basePrice.currency']);

    expect(albumFieldsOf(cleared, [], []).basePrice).toBeUndefined();
  });

  it('解除しても、まとまりの外は変わらない', () => {
    const cleared = withCleared(draftOf(detail), ['basePrice.amount', 'basePrice.currency']);

    expect(cleared.title).toBe('アルバム');
    expect(cleared['event.name']).toBe('イベント');
  });

  /*
   * 額の欄だけを空にした入力は、通貨が残るためまとまりごと送られる。額の必須はバックエンドが返す
   * （画面が規則を持たない）。解除の操作が要るのはこのため。
   */
  it('額の欄だけを空にした入力は、通貨が残る限りまとまりを送る', () => {
    const halfCleared = withValue(draftOf(detail), 'basePrice.amount', '');

    expect(albumFieldsOf(halfCleared, [], []).basePrice).toEqual({
      amount: undefined,
      currency: 'JPY',
    });
  });
});

describe('原作の出典の記述', () => {
  it('照会の値を、そのまま欄の初期値にする', () => {
    expect(draftOf(detail).originalWorkNote).toBe('「○○」より各曲');
  });

  it('記述を持たない作品は空文字になる', () => {
    expect(draftOf({ ...detail, originalWorkNote: null }).originalWorkNote).toBe('');
  });

  it('入力された記述を、加工せずそのまま送る', () => {
    const fields = albumFieldsOf(
      withValue(EMPTY_DRAFT, 'originalWorkNote', '「○○」より各曲'),
      [],
      [],
    );

    expect(fields.originalWorkNote).toBe('「○○」より各曲');
  });

  it('空にした欄は送らない（記述なしへの置換になる）', () => {
    const fields = albumFieldsOf(withValue(draftOf(detail), 'originalWorkNote', ''), [], []);

    expect(fields.originalWorkNote).toBeUndefined();
  });
});

describe('外部音源', () => {
  const withAudios = {
    ...detail,
    externalAudios: [
      { externalAudioId: 'audio-1', displayOrder: 1, url: 'https://example.com/one' },
      { externalAudioId: 'audio-2', displayOrder: 2, url: 'https://example.com/two' },
    ],
  } satisfies AdminAlbumDetail;

  it('照会の表示順を捨て、並びだけを初期値にする', () => {
    expect(audioDraftsOf(withAudios)).toEqual([
      { externalAudioId: 'audio-1', url: 'https://example.com/one' },
      { externalAudioId: 'audio-2', url: 'https://example.com/two' },
    ]);
  });

  it('送るときも表示順を持たず、配列の並びがそのまま順になる', () => {
    const fields = albumFieldsOf(EMPTY_DRAFT, audioDraftsOf(withAudios), []);

    expect(fields.externalAudios).toEqual([
      { externalAudioId: 'audio-1', url: 'https://example.com/one' },
      { externalAudioId: 'audio-2', url: 'https://example.com/two' },
    ]);
  });

  it('足したばかりの行はIDを送らない（新しい音源として作られる）', () => {
    const fields = albumFieldsOf(
      EMPTY_DRAFT,
      [{ externalAudioId: null, url: 'https://example.com/new' }],
      [],
    );

    expect(fields.externalAudios).toEqual([{ url: 'https://example.com/new' }]);
  });

  it('音源を持たない作品は空の並びを送る（音源なしへの置換になる）', () => {
    expect(albumFieldsOf(EMPTY_DRAFT, [], []).externalAudios).toEqual([]);
  });
});

describe('曲目', () => {
  const withTracks = {
    ...detail,
    tracks: [
      {
        trackId: 'track-1',
        sectionKey: 2,
        sectionTitle: '港',
        trackNo: 1,
        displayTitle: '1曲目',
        title: '1曲目',
        artistDisplayName: null,
        artistSortKey: null,
        tunes: [
          {
            seq: 1,
            tuneId: null,
            synonymId: null,
            masterTitle: null,
            publishedTuneId: null,
            synonyms: null,
            defaultComposerCredit: null,
            defaultArrangerCredit: null,
            tuneTitle: 'チューン1',
            composerCreditOverride: 'Trad.',
            arrangerCreditOverride: null,
            sourcePerformerCredit: '元の奏者',
            linkUrl: null,
          },
        ],
      },
    ],
  } satisfies AdminAlbumDetail;

  it('照会の番号と登場順を捨て、並びだけを初期値にする', () => {
    expect(trackDraftsOf(withTracks)).toEqual([
      {
        trackId: 'track-1',
        sectionKey: 2,
        sectionTitle: '港',
        title: '1曲目',
        artistDisplayName: '',
        artistSortKey: '',
        tunes: [
          {
            tuneTitle: 'チューン1',
            composerCreditOverride: 'Trad.',
            arrangerCreditOverride: '',
            sourcePerformerCredit: '元の奏者',
            linkUrl: '',
          },
        ],
      },
    ]);
  });

  it('送るときも番号を持たず、配列の並びがそのまま順になる', () => {
    const fields = albumFieldsOf(EMPTY_DRAFT, [], trackDraftsOf(withTracks));

    expect(fields.tracks).toEqual([
      {
        trackId: 'track-1',
        sectionKey: 2,
        sectionTitle: '港',
        title: '1曲目',
        artistDisplayName: undefined,
        artistSortKey: undefined,
        tunes: [
          {
            tuneTitle: 'チューン1',
            composerCreditOverride: 'Trad.',
            arrangerCreditOverride: undefined,
            sourcePerformerCredit: '元の奏者',
            linkUrl: undefined,
          },
        ],
      },
    ]);
  });

  it('足したばかりの行はIDを送らない（新しいトラックとして作られる）', () => {
    const fields = albumFieldsOf(EMPTY_DRAFT, [], [{ ...EMPTY_TRACK, title: '足した1曲目' }]);

    expect(fields.tracks).toEqual([
      {
        trackId: undefined,
        title: '足した1曲目',
        artistDisplayName: undefined,
        artistSortKey: undefined,
        tunes: [],
      },
    ]);
  });

  it('曲目を持たない作品は空の並びを送る（曲目なしへの置換になる）', () => {
    expect(albumFieldsOf(EMPTY_DRAFT, [], []).tracks).toEqual([]);
  });
});
