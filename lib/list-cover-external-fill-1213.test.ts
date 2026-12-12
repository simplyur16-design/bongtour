import { describe, expect, it } from 'vitest'
import { BLUR_MIN_LAPLACIAN_STDEV, candidateCityVerdict, candidateIsAi, candidateLicenseOk, createHostDownloader, DOWNLOAD_MIN_INTERVAL_MS, runListCoverExternalFill, type ExtCandidate, type ExtFillDeps, type ExtProvider } from '@/lib/list-cover-external-fill-1213'

const cand = (provider: ExtProvider, o: Partial<ExtCandidate>): ExtCandidate => ({ provider, id: provider + '-1', url: 'https://cdn.example.org/' + provider + '.jpg', pageUrl: null, title: '', license: provider === 'Pixabay' ? 'Pixabay Content License' : 'CC0', ...o })

function fakeDeps(o: { search: Record<ExtProvider, ExtCandidate[]>; blur?: Record<string, number>; hash?: Record<string, string>; known?: string[] }) {
  const calls: string[] = []
  const saved: string[] = []
  const backups: string[] = []
  const deps: ExtFillDeps = {
    emptyCities: async () => [{ city: '미야코지마', cards: ['미야코지마 6박7일'] }],
    search: async (p, q) => { calls.push('search:' + p + ':' + q); return o.search[p] },
    download: async (url) => { calls.push('get:' + url); return { ok: true, bytes: Buffer.from(url) } },
    analyze: async (b) => { const u = b.toString(); return { hash: o.hash?.[u] ?? 'abcdabcdabcdabcd', blurScore: o.blur?.[u] ?? 50, webp: Buffer.from('w') } },
    knownHashes: async () => o.known ?? [],
    backupPool: async (city) => { backups.push(city); calls.push('backup:' + city) },
    savePhoto: async ({ c }) => { saved.push(c.url); calls.push('save:' + c.url); return { filePath: 'pp/' + c.id } },
  }
  return { deps, calls, saved, backups }
}

describe('목록 카드 외부 사진 채우기 (fixture 응답, 외부 요청 0)', () => {
  it('라이선스: Pixabay Content License·CC0·Public Domain 만, Pexels·Unsplash·CC BY 는 아님', () => {
    expect(candidateLicenseOk(cand('Pixabay', {}))).toBe(true)
    expect(candidateLicenseOk(cand('Openverse', { license: 'Public Domain Mark' }))).toBe(true)
    expect(candidateLicenseOk(cand('Wikimedia', { license: 'CC BY-SA 4.0' }))).toBe(false)
    expect(candidateLicenseOk(cand('Openverse', { pageUrl: 'https://www.pexels.com/photo/x-1/' }))).toBe(false)
  })
  it('도시: 원본 제목이 카드 도시를 말해야 — 다른 곳·장소 없음은 아님', () => {
    expect(candidateCityVerdict(cand('Pixabay', { pageUrl: 'https://pixabay.com/photos/miyakojima-beach-sea-123456/' }), '미야코지마')).toBe('ok')
    expect(candidateCityVerdict(cand('Pixabay', { pageUrl: 'https://pixabay.com/photos/prague-old-town-123456/' }), '미야코지마')).toBe('sourceOtherPlace')
    expect(candidateCityVerdict(cand('Openverse', { title: 'brown rock formation above body of water' }), '미야코지마')).toBe('sourceNoPlace')
  })
  it('순서 Pixabay → Openverse → Wikimedia, 흐림·같은 사진·다른 곳은 건너뛰고 첫 통과 사진만 저장(쓰기 전 백업)', async () => {
    const f = fakeDeps({
      search: {
        Pixabay: [
          cand('Pixabay', { id: 'p1', url: 'https://cdn.pixabay.com/p1.jpg', pageUrl: 'https://pixabay.com/photos/prague-castle-111111/' }),
          cand('Pixabay', { id: 'p2', url: 'https://cdn.pixabay.com/p2.jpg', pageUrl: 'https://pixabay.com/photos/miyakojima-beach-222222/' }),
          cand('Pixabay', { id: 'p3', url: 'https://cdn.pixabay.com/p3.jpg', pageUrl: 'https://pixabay.com/photos/miyakojima-bridge-333333/' }),
        ],
        Openverse: [cand('Openverse', { id: 'o1', url: 'https://live.example.org/o1.jpg', title: 'Miyakojima Irabu Bridge' })],
        Wikimedia: [],
      },
      blur: { 'https://cdn.pixabay.com/p2.jpg': BLUR_MIN_LAPLACIAN_STDEV - 1 },
      hash: { 'https://cdn.pixabay.com/p3.jpg': '1111222233334444' },
      known: ['1111222233334444'],
    })
    const r = await runListCoverExternalFill(f.deps)
    expect(f.saved).toEqual(['https://live.example.org/o1.jpg'])
    expect(r.filled).toEqual({ Pixabay: 0, Openverse: 1, Wikimedia: 0 })
    expect(r.rows[0]!.reasons).toEqual(expect.arrayContaining(['Pixabay 제목 sourceOtherPlace', 'Pixabay 흐림', 'Pixabay 같은 사진']))
    expect(f.calls.indexOf('backup:미야코지마')).toBeLessThan(f.calls.indexOf('save:https://live.example.org/o1.jpg'))
    expect(f.calls.filter((c) => c.startsWith('search:Wikimedia'))).toEqual([])
  })
  it('맞는 사진이 없으면 빈 칸 그대로·쓰기 0·백업 0, 이유를 남긴다', async () => {
    const f = fakeDeps({ search: { Pixabay: [], Openverse: [cand('Openverse', { title: 'rock' })], Wikimedia: [cand('Wikimedia', { license: 'CC BY 4.0', title: 'Miyakojima' })] } })
    const r = await runListCoverExternalFill(f.deps)
    expect(r.empty).toBe(1)
    expect(f.saved).toEqual([])
    expect(f.backups).toEqual([])
    expect(r.rows[0]!.reasons).toEqual(expect.arrayContaining(['Pixabay 결과 없음(또는 멈춤)', 'Openverse 제목 sourceNoPlace', 'Wikimedia 라이선스']))
  })
  it('사진 받기: 호스트별 최소 5초 간격·동시 1, 403/429/시간초과면 그 호스트 즉시 멈춤·재시도 0, 받은 것은 다시 받지 않음', async () => {
    let t = 0
    const waits: number[] = []
    const seen: string[] = []
    const fetchImpl = (async (u: string) => {
      seen.push(u)
      if (u.endsWith('429.jpg')) return new Response('', { status: 429 })
      if (u.endsWith('slow.jpg')) throw new DOMException('timeout', 'TimeoutError')
      return new Response(new Uint8Array([1, 2, 3]), { status: 200 })
    }) as unknown as typeof fetch
    const d = createHostDownloader({ fetchImpl, now: () => t, sleep: async (ms) => { waits.push(ms); t += ms } })
    const [a, b] = await Promise.all([d.download('https://h1.example/a.jpg'), d.download('https://h1.example/b.jpg')])
    expect(a.ok && b.ok).toBe(true)
    expect(waits).toEqual([DOWNLOAD_MIN_INTERVAL_MS])
    await d.download('https://h1.example/a.jpg')
    expect(seen.filter((u) => u.endsWith('/a.jpg')).length).toBe(1)
    expect(await d.download('https://h2.example/429.jpg')).toEqual({ ok: false, why: 'http_429' })
    expect(await d.download('https://h2.example/ok.jpg')).toEqual({ ok: false, why: 'host_stopped' })
    expect(await d.download('https://h3.example/slow.jpg')).toEqual({ ok: false, why: 'timeout_or_network' })
    expect(await d.download('https://h3.example/ok.jpg')).toEqual({ ok: false, why: 'host_stopped' })
    expect(seen.filter((u) => u.includes('h2.example') || u.includes('h3.example'))).toEqual(['https://h2.example/429.jpg', 'https://h3.example/slow.jpg'])
  })
  it('AI 생성 사진 제외: 꼬리표·제목·설명·주소에 AI 표시가 있으면 도시가 맞아도 쓰지 않고 다음 후보로', async () => {
    expect(candidateIsAi(cand('Pixabay', { tags: ['miyakojima', 'ai generated'] }))).toBe(true)
    expect(candidateIsAi(cand('Pixabay', { tags: ['ai'] }))).toBe(true)
    expect(candidateIsAi(cand('Openverse', { title: 'Miyakojima beach (Gemini)' }))).toBe(true)
    expect(candidateIsAi(cand('Openverse', { description: 'AI-generated image' }))).toBe(true)
    expect(candidateIsAi(cand('Wikimedia', { url: 'https://upload.wikimedia.org/x/Midjourney_Miyakojima.jpg' }))).toBe(true)
    expect(candidateIsAi(cand('Pixabay', { tags: ['miyakojima', 'beach', 'sea'], pageUrl: 'https://pixabay.com/photos/miyakojima-beach-222222/' }))).toBe(false)
    const f = fakeDeps({
      search: {
        Pixabay: [
          cand('Pixabay', { id: 'p1', url: 'https://cdn.pixabay.com/p1.jpg', pageUrl: 'https://pixabay.com/photos/miyakojima-beach-111111/', tags: ['miyakojima', 'ai generated'] }),
          cand('Pixabay', { id: 'p2', url: 'https://cdn.pixabay.com/p2.jpg', pageUrl: 'https://pixabay.com/photos/miyakojima-bridge-222222/', tags: ['miyakojima', 'bridge'] }),
        ],
        Openverse: [],
        Wikimedia: [],
      },
    })
    const r = await runListCoverExternalFill(f.deps)
    expect(f.saved).toEqual(['https://cdn.pixabay.com/p2.jpg'])
    expect(f.calls.filter((c) => c === 'get:https://cdn.pixabay.com/p1.jpg')).toEqual([])
  })
})
