import { describe, expect, it } from "vitest";
import {
  renderArticle,
  renderPageFrame,
  renderSiteNav,
  type ArticlePresentation,
  type AlbumPresentation,
  renderAlbum,
} from "./index";

const article: ArticlePresentation = {
  articleType: "NOTE",
  title: "<script>title</script>",
  body: "<img src=x onerror=alert(1)>",
  bodyFormat: "PLAIN_TEXT",
  publishedAt: null,
  tags: ["<tag>"],
  albums: [],
};
const album: AlbumPresentation = {
  albumId: "a/b",
  title: "<album>",
  artistDisplayName: "<artist>",
  originalWorkNote: null,
  releaseDate: "2026-08-14",
  catalogNumber: null,
  isdn: null,
  description: "**作品の説明**",
  descriptionFormat: "MARKDOWN",
  tracks: [
    { trackNo: 1, title: "<track>", artistDisplayName: null, tunes: [] },
  ],
  externalAudios: [],
  coverImageUrl: "/assets/cover.png",
  eventName: "イベント",
  eventDate: "2026-08-15",
  eventPlace: "会場",
  eventSpaceNumber: "A-01",
  eventCircleName: "<circle>",
  eventNote: "<note>",
  basePrice: { amount: 1200, currency: "JPY" },
};

describe("作品の頒布先", () => {
  it("イベントのない作品でも頒布先を順に表示し、名前とURLをエスケープする", () => {
    const html = renderAlbum({ ...album, eventName: null, storeLinks: [
      { label: "<店舗>", url: "https://shop.example.test/item?a=1&b=2" },
      { label: "音楽サイト", url: "https://music.example.test/album" },
    ] }, "/assets");
    expect(html).toContain('href="https://shop.example.test/item?a=1&amp;b=2"');
    expect(html).toMatch(/data-album-distribution.*&lt;店舗&gt;.*音楽サイト/s);
  });
  it("リンクのない作品や危険なURLだけの作品に空の節を作らない", () => {
    const item = { ...album, eventName: null };
    expect(renderAlbum(item, "/assets")).not.toContain("data-album-distribution");
    expect(renderAlbum({ ...item, storeLinks: [
      { label: "不正", url: "javascript:alert(1)" },
      { label: "不正", url: "https://user@example.test/" },
    ] }, "/assets")).not.toContain("data-album-distribution");
  });
});

describe("曲目の見出し", () => {
  it("同名でも別のまとまりを区別し、見出しなしの曲で区切り、再登場しても通し番号を保つ", () => {
    const tracks = [1, 1, 2, null, 2, 1].map((sectionKey, i) => ({
      trackNo: i + 1,
      title: "曲" + String(i + 1),
      artistDisplayName: null,
      sectionKey,
      sectionTitle: sectionKey === null ? null : "<港>",
      tunes: [],
    }));
    const work = { ...album, tracks };
    const html = renderAlbum(work, "/assets");
    expect(html.match(/data-track-section/g)).toHaveLength(4);
    expect(html.match(/&lt;港&gt;/g)).toHaveLength(4);
    expect(html).not.toContain("<港>");
    expect(html).toMatch(/曲1.*曲2.*曲3.*<\/section>.*曲4.*data-track-section.*曲5.*曲6/u);
    expect(html).toContain('start="5"');
    const embedded = renderArticle({ ...article, albums: [work], articleType: "ALBUM" }, "/assets");
    expect(embedded.match(/data-track-section/g)).toHaveLength(4);
    expect(renderAlbum(album, "/assets")).not.toContain("data-track-section");
  });
});

describe("公開試聴", () => {
  const legacy = { ...album, externalAudios: [{ url: "https://soundcloud.com/example/demo" }] };
  const first = { version: "00000000-0000-4000-8000-000000000011" };
  const second = { version: "00000000-0000-4000-8000-000000000022" };

  it("選択した版の順序を作品と記事で揃え、操作前は音声の取得先を設定しない", () => {
    const migrated = { ...legacy, publicDemos: [second, first] };
    const pages = [
      renderAlbum(migrated, "/assets"),
      renderArticle({ ...article, albums: [migrated] }, "/assets"),
    ];
    pages.forEach((page) => {
      expect(page.indexOf(second.version)).toBeGreaterThan(0);
      expect(page.indexOf(first.version)).toBeGreaterThan(page.indexOf(second.version));
      expect(page).toContain("&lt;album&gt; の試聴 2を再生");
      expect(page).not.toMatch(/soundcloud|<audio[^>]*src=|<source|\.m4a/);
    });
  });

  it("保留中の試聴を維持し、終了時には旧埋め込みへ戻さない", () => {
    expect(renderAlbum(legacy, "/assets")).toContain("w.soundcloud.com");
    const ended = renderAlbum({ ...legacy, publicDemos: [] }, "/assets");
    expect(ended).toContain("data-album-cover");
    expect(ended).not.toMatch(/data-album-audio|<audio|soundcloud/);
  });

  it("版以外の文字列から音源の参照を作らない", () => {
    const invalid = { ...legacy, publicDemos: [{ version: "../private-audio/track" }] };
    expect(renderAlbum(invalid, "/assets")).not.toMatch(/private-audio|<audio|soundcloud/);
  });
});

describe("公開記事の描画", () => {
  it.each([
    ["ALBUM", "Event", "イベント参加"],
    ["NOTE", "Note", "読み物"],
    ["NEWS", "News", "ニュース"],
    ["EVENT", "Event", "イベント参加"],
    ["OTHER", "Other", "その他"],
  ])("タイトルと独立して %s の階層を表示する", (articleType, label, description) => {
    const html = renderArticle({ ...article, articleType, title: "News" }, "/assets");
    expect(html).toContain(`lang="en">Article – ${label}</span>`);
    expect(html).toContain(`class="sr-only">記事の種類は${description}です</span>`);
    expect(html).toContain(">News</h1>");
  });

  it("未知の種別は親カテゴリだけを示す", () => {
    const html = renderArticle({ ...article, articleType: "<script>" }, "/assets");
    expect(html).toContain('lang="en">Article</span>');
    expect(html).not.toContain("<script>");
  });

  it("未公開の日時は作らず、タイトル・タグ・平文をエスケープする", () => {
    const html = renderArticle(article, "/assets");
    expect(html).toContain("&lt;script&gt;title&lt;/script&gt;");
    expect(html).toContain("&lt;tag&gt;");
    expect(html).toContain("&lt;img src=x onerror=alert(1)&gt;");
    expect(html).not.toContain("<time");
    expect(html).not.toContain("<script");
    expect(html).not.toContain("この記事の作品");
  });
  it("公開日時と作品詳細を描画し、曲目の後ろにイベントと額を置く", () => {
    const html = renderArticle(
      { ...article, publishedAt: "2026-08-15T16:00:00Z", albums: [album] },
      "/assets",
    );
    expect(html).toContain("2026年8月16日");
    expect(html).toContain("2026年8月15日");
    expect(html).toContain("data-public-album");
    expect(html).toContain("&lt;track&gt;");
    expect(html).not.toContain("<strong>作品の説明</strong>");
    expect(renderAlbum(album, "/assets")).toContain("<strong>作品の説明</strong>");
    expect(html.indexOf("data-album-tracks")).toBeLessThan(
      html.indexOf("data-album-event"),
    );
    expect(html.indexOf("data-album-event")).toBeLessThan(
      html.indexOf("data-album-price"),
    );
    expect(html).toContain('src="/assets/cover.png"');
    expect(html).toContain("頒布価格 1,200円");
    expect(html).toContain("&lt;note&gt;");
    expect(html).toContain('translate="no"');
  });
  it("作品共通の頒布先をイベントの前に置き、記事の節を頒価で締める", () => {
    const storeLinks = [
      { label: "未変換", url: "https://shop.example.test/作品　紹介" },
      { label: "委託先", url: "https://music.example.test/作品%E3%80%80紹介" },
    ];
    const work = { ...album, storeLinks };
    const html = renderArticle({ ...article, albums: [work] }, "/assets");
    expect(html).toMatch(/data-album-stores.*data-album-event.*data-album-price[^>]*>頒布価格 1,200円<\/p><\/section>/s);
    [html, renderAlbum(work, "/assets")].forEach((page) => {
      expect(page).not.toContain("未変換");
      expect(page).toContain('href="https://music.example.test/作品%E3%80%80紹介"');
    });
  });
  it("頒布情報の節に、日付・名・会場の行とスペース・サークル名の行、価格を置き、スペース番号だけを立てる", () => {
    const html = renderArticle({ ...article, albums: [album] }, "/assets");
    expect(html).toContain(
      '<section data-album-distribution class="space-y-2"><h3 class="text-lg font-medium">頒布情報</h3>',
    );
    expect(html).toContain(
      '<p><time datetime="2026-08-15">2026年8月15日</time> <span translate="no" class="notranslate">イベント</span> 会場<br />\n<strong class="text-foreground font-semibold">A-01</strong> <span translate="no" class="notranslate">&lt;circle&gt;</span></p>',
    );
    expect(html).not.toMatch(/<strong[^>]*>会場/u);
    /* 価格は頒布情報の子。節の中に入り、節の閉じより前にある */
    const section = /<section data-album-distribution[\s\S]*?<\/section>/u.exec(html)?.[0];
    expect(section).toContain("data-album-price");
    /* 作品ページは価格を持たないが、節の見出しは同じ */
    expect(renderAlbum(album, "/assets")).toContain(
      '<h2 class="text-lg font-medium">頒布情報</h2>',
    );
  });
  it("記事へ展開した作品は、見出し・発売日・品番を出さず、曲目を畳み、原作の出典を曲目の後ろに置く", () => {
    const note = {
      ...album,
      originalWorkNote: "「原作」より各曲",
      catalogNumber: "CAT-001",
    };
    const embedded = renderArticle({ ...article, albums: [note] }, "/assets");
    expect(embedded).not.toContain('<h2 class="text-3xl');
    expect(embedded).not.toContain("2026年8月14日");
    expect(embedded).not.toContain("CAT-001");
    expect(embedded).toContain('aria-label="&lt;album&gt;"');
    expect(embedded).toContain("<details data-album-tracks");
    expect(embedded).not.toContain("<details data-album-tracks open");
    expect(embedded.indexOf("data-album-tracks")).toBeLessThan(
      embedded.indexOf("data-album-original-work"),
    );
    expect(embedded.indexOf("data-album-original-work")).toBeLessThan(
      embedded.indexOf("data-album-event"),
    );
    expect(embedded).toContain("「原作」より各曲");

    const standalone = renderAlbum(note, "/assets");
    expect(standalone).toContain("&lt;album&gt;</span></h1>");
    expect(standalone).toContain("2026年8月14日");
    expect(standalone).toContain("CAT-001");
    expect(standalone.indexOf("data-album-tracks")).toBeLessThan(
      standalone.indexOf("data-album-original-work"),
    );
  });
  it("試聴の枠は正方形で上限の高さを持ち、アートワークを出す visual 表示で埋め込む", () => {
    const html = renderAlbum(
      {
        ...album,
        externalAudios: [{ url: "https://soundcloud.com/example/test" }],
      },
      "/assets",
    );
    expect(html).toContain("mx-auto block aspect-square w-full max-w-[700px]");
    expect(html).not.toContain("max-h-[700px]");
    expect(html).toContain("visual=true");
    expect(html).not.toContain('height="166"');
  });
  it.each([
    "javascript:alert(1)",
    "data:text/html,test",
    "//other.invalid/image",
    "/\\other.invalid/image",
  ])("危険な画像URL %s を描画しない", (url) => {
    expect(
      renderArticle(
        { ...article, albums: [{ ...album, coverImageUrl: url }] },
        "/assets",
      ),
    ).not.toContain("<img");
  });
  it("Markdown は共有の記法と画像配信ベース判定を通す", () => {
    const html = renderArticle(
      {
        ...article,
        bodyFormat: "MARKDOWN",
        body: "## 見出し\n\n![ok](/assets/image.png)\n\n![bad](/elsewhere/image.png)\n\n<script>alert(1)</script>",
      },
      "/assets",
    );
    expect(html).toContain("<h2>見出し</h2>");
    expect(html).toContain('src="/assets/image.png"');
    expect(html).not.toContain('src="/elsewhere');
    expect(html).not.toContain("<script");
  });
  it("任意項目を持たない作品は空の行や壊れた画像を出さない", () => {
    const html = renderArticle(
      {
        ...article,
        albums: [{
          ...album,
          eventName: null,
          coverImageUrl: null,
          basePrice: null,
        }],
      },
      "/assets",
    );
    expect(html).not.toContain("data-album-event");
    expect(html).not.toContain("<img");
    expect(html).not.toContain("頒布価格");
    expect(html).not.toContain("頒布情報");
    expect(html).not.toContain("会場");
  });
  it("複数作品の曲目と試聴を各見出しの下に並べ、本文と補足は一度ずつ表示する", () => {
    const second = {
      ...album,
      albumId: "second",
      title: "作品B",
      externalAudios: [{ url: "https://soundcloud.com/example/test" }],
      tracks: [{ trackNo: 1, title: "曲B", artistDisplayName: null, tunes: [] }],
    };
    const html = renderArticle({
      ...article, body: "本文A\n\n## 補足C", bodyFormat: "MARKDOWN", albums: [album, second],
    }, "/assets");
    expect(html.match(/data-article-body|data-article-details|本文A|補足C/g)).toEqual([
      "data-article-body", "本文A", "data-article-details", "補足C",
    ]);
    expect(html.match(/data-public-album/g)).toHaveLength(2);
    expect(html).toMatch(/<h2[^>]*>.*?&lt;album&gt;.*?&lt;track&gt;.*?<h2[^>]*>.*?作品B.*?data-album-audio.*?曲B/s);
    expect(html).not.toContain("作品の説明");
  });
  it("記事は本文を一度だけ表示し、説明の直後に曲目、補足を置く", () => {
    const withAudio = {
      ...album,
      externalAudios: [{ url: "https://soundcloud.com/example/test" }],
    };
    const html = renderArticle({ ...article, body: "説明文\n\n## 頒布の案内\n\n補足本文", bodyFormat: "MARKDOWN", albums: [withAudio] }, "/assets");
    expect(html.indexOf("data-album-audio")).toBeLessThan(
      html.indexOf("prose-body"),
    );
    expect(html.indexOf("data-article-body")).toBeLessThan(
      html.indexOf("data-album-tracks"),
    );
    expect(html.indexOf("data-album-tracks")).toBeLessThan(html.indexOf("data-article-details"));
    expect(html.match(/説明文/gu)).toHaveLength(1);
    expect(html.match(/補足本文/gu)).toHaveLength(1);
    expect(html).not.toContain("作品の説明");
    expect(html).not.toContain("<img");
    expect(html).not.toContain("試聴</");
    const standalone = renderAlbum(withAudio, "/assets");
    expect(standalone).toContain("<h1");
    expect(standalone).not.toContain("data-article-body");
    expect(standalone).not.toContain("data-album-price");
  });
  it("イベント参加記事ではおしながきだけを頒布情報の後へ移す", () => {
    const body = "紹介文\n\n### おしながき\n\n[![一覧](/assets/list.jpg)](/assets/list.jpg)\n\n### 注意\n\n補足本文";
    const input = { ...article, articleType: "ALBUM", body, bodyFormat: "MARKDOWN", albums: [album] };
    const html = renderArticle(input, "/assets");
    expect(html.match(/紹介文|data-album-tracks|補足本文|data-album-distribution|おしながき|alt="一覧"/gu)).toEqual([
      "紹介文", "data-album-tracks", "補足本文", "data-album-distribution", "おしながき", 'alt="一覧"',
    ]);
    expect(html).toContain('<a href="/assets/list.jpg"><img src="/assets/list.jpg" alt="一覧"></a>');
    expect(renderArticle({ ...input, albums: [] }, "/assets")).toMatch(/おしながき.*補足本文/s);
    expect(renderArticle({ ...input, albums: [album, album] }, "/assets")).toMatch(/data-album-distribution.*data-album-distribution.*おしながき.*補足本文/s);
    expect(renderArticle({ ...input, articleType: "NOTE" }, "/assets")).toMatch(/おしながき.*補足本文.*data-album-distribution/s);
    expect(renderAlbum({ ...album, description: body }, "/assets")).toMatch(/おしながき.*補足本文.*data-album-distribution/s);
  });
  it("作品単独でも説明、曲目、見出し以降の補足の順を保つ", () => {
    const html = renderAlbum({ ...album, description: "説明文\n\n## 注意事項\n\n大切な注記" }, "/assets");
    expect(html.indexOf("説明文")).toBeLessThan(html.indexOf("data-album-tracks"));
    expect(html.indexOf("data-album-tracks")).toBeLessThan(html.indexOf("注意事項"));
    expect(html).toContain("大切な注記");
  });
  it("説明文が無く注意事項から始まる場合も、注意事項は曲目より下に置く", () => {
    const body = "## 注意事項\n\n保持する注記\n\n## 頒布案内\n\n店舗への案内";
    const standalone = renderAlbum({ ...album, description: body }, "/assets");
    const embedded = renderArticle({ ...article, body, bodyFormat: "MARKDOWN", albums: [album] }, "/assets");
    for (const html of [standalone, embedded]) {
      expect(html.indexOf("data-album-tracks")).toBeLessThan(html.indexOf("注意事項"));
      expect(html.indexOf("注意事項")).toBeLessThan(html.indexOf("頒布案内"));
      expect(html).toContain("保持する注記");
      expect(html).toContain("店舗への案内");
    }
  });
  it("音源を持たない作品は、カバー画像をプレイヤーと同じ枠に置く", () => {
    const html = renderAlbum(album, "/assets");
    expect(html).toContain(
      '<img data-album-cover class="border-border mx-auto block aspect-square w-full max-w-[700px] rounded-md border object-cover"',
    );
    expect(html.indexOf("</header>")).toBeLessThan(html.indexOf("data-album-cover"));
    expect(html.indexOf("data-album-cover")).toBeLessThan(html.indexOf("prose-body"));
  });
  it("同じ表記でも公開中の参照だけを作品と紹介記事のリンクにする", () => {
    const tune = {
      tuneTitle: "別題<A>",
      composerCreditOverride: null,
      arrangerCreditOverride: null,
      sourcePerformerCredit: "録音",
    };
    const work = { ...album, tracks: [{
      trackNo: 1, title: "組曲", artistDisplayName: null,
      tunes: [{ ...tune, publishedTuneId: "selected" }, { ...tune, publishedTuneId: null }, tune],
    }] };
    for (const html of [renderAlbum(work, "/assets"), renderArticle({ ...article, albums: [work] }, "/assets")]) {
      expect(html.match(/href="\/tunes\/selected"/g)).toHaveLength(1);
      expect(html.match(/別題&lt;A&gt;/g)).toHaveLength(3);
      expect(html).not.toContain("<A>");
    }
  });
  it("作品の概要と曲目クレジットも安全に描画する", () => {
    const html = renderAlbum(
      {
        ...album,
        description: "<script>alert(1)</script>",
        tracks: [
          {
            trackNo: 1,
            title: "<track>",
            artistDisplayName: "<artist>",
            tunes: [
              {
                tuneTitle: "<tune>",
                composerCreditOverride: "<composer>",
                arrangerCreditOverride: "<arranger>",
                sourcePerformerCredit: "<source>",
              },
            ],
          },
        ],
      },
      "/assets",
    );
    expect(html).not.toContain("<script");
    expect(html).toContain("&lt;tune&gt;");
    expect(html).toContain("&lt;composer&gt;");
    expect(html).toContain("&lt;arranger&gt; / 出典演奏: &lt;source&gt;");
  });
  it("外枠のサイト文言をエスケープし、フッターの有無と見出しの役割を保つ", () => {
    const html = renderPageFrame(
      {
        name: "<site>",
        isHome: false,
        copyrightHolder: "<holder>",
        year: 2026,
      },
      renderArticle(article, "/assets"),
      renderSiteNav(),
    );
    expect(html).toContain("&lt;site&gt;");
    expect(html).toContain("© 2026 &lt;holder&gt;");
    expect(html).toContain("<main");
    expect(html).toContain('aria-label="主要な導線"');
    expect(
      renderPageFrame(
        { name: "Site", isHome: true, copyrightHolder: null, year: 2026 },
        "",
        "",
      ),
    ).not.toContain("<footer");
  });
});

describe("イベント参加記事の掲載作品", () => {
  const menuAlbums = [
    { albumId: "one", title: "<旧作>", published: true },
    { albumId: "draft", title: "未公開", published: false },
    { albumId: "two", title: "新作", published: true },
  ];
  it.each([[], [album], [album, album]].map((albums) => ({ albums })))(
    "手書きの節を残して作品リンクを一度だけ表示する", ({ albums }) => {
      const html = renderArticle({
        ...article, articleType: albums.length === 0 ? "EVENT" : "ALBUM",
        bodyFormat: "MARKDOWN", body: "## おしながき\n\n手書きの案内", albums, menuAlbums,
      }, "/assets");
      expect(html.match(/手書きの案内/g)).toHaveLength(1);
      expect(html.match(/aria-label="お品書き"/g)).toHaveLength(1);
      expect(html).toMatch(/手書きの案内.*href="\/albums\/one">&lt;旧作&gt;.*href="\/albums\/two">新作/s);
      expect(html).not.toContain("未公開");
      expect(html).not.toContain("/albums/draft");
    },
  );
  it("他の種別と公開作品のない記事には空の一覧を作らない", () => {
    expect(renderArticle({ ...article, menuAlbums }, "")).not.toContain('aria-label="お品書き"');
    expect(renderArticle({
      ...article, articleType: "EVENT", menuAlbums: menuAlbums.slice(1, 2),
    }, "")).not.toContain('aria-label="お品書き"');
  });
});
