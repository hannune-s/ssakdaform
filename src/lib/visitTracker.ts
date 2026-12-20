import { supabase } from '@/lib/supabase';

export interface VisitLogData {
  targetStoreId: string;
  channel: 'Mobile Web' | 'PC Web' | 'App';
  path: string;
  pageType: 'store_qr' | 'blog' | 'form';
  visitCount: number;
  visitorId: string;
  referrer: string;
  sourceCode?: string;
  isAdmin: boolean;
  visitedAt: string;
}

function getOrCreateVisitorId(): string {
  try {
    let id = localStorage.getItem('ssakdaform_visitor_id');
    if (!id) {
      id = 'v_' + Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
      localStorage.setItem('ssakdaform_visitor_id', id);
    }
    return id;
  } catch {
    return 'guest';
  }
}

function detectChannel(): 'Mobile Web' | 'PC Web' | 'App' {
  if (typeof window === 'undefined') return 'PC Web';
  const isStandalone =
    window.matchMedia?.('(display-mode: standalone)')?.matches ||
    (window.navigator as unknown as { standalone?: boolean })?.standalone === true;
  if (isStandalone) return 'App';

  const ua = navigator.userAgent.toLowerCase();
  const isMobile = /iphone|ipad|ipod|android|mobile|samsungbrowser|kakaotalk|naver|daangn|karrot/.test(ua);
  return isMobile ? 'Mobile Web' : 'PC Web';
}

function mapExplicitSourceTag(rawTag: string): string | null {
  const tag = rawTag.trim().toLowerCase();
  if (!tag) return null;
  if (tag === 'qr' || tag === 'store_qr' || tag === 'poster' || tag === 'offline') {
    return '매장 현장 QR';
  }
  if (tag === 'daangn' || tag === 'karrot' || tag === 'carrot' || tag === '당근') {
    return '당근마켓';
  }
  if (tag === 'naver' || tag === 'place' || tag === 'naverblog') {
    return '네이버';
  }
  if (tag === 'blog' || tag === 'hanook') {
    return '미니블로그';
  }
  if (tag === 'insta' || tag === 'instagram' || tag === 'ig') {
    return '인스타그램';
  }
  if (tag === 'kakao' || tag === 'kakaotalk' || tag === 'sms' || tag === 'msg') {
    return '카톡 / 문자';
  }
  if (tag === 'push' || tag === 'notice' || tag === 'sale' || tag === 'alert') {
    return '푸시 알림 클릭';
  }
  return rawTag.trim();
}

function detectReferrerSource(visitCount: number, channel: 'Mobile Web' | 'PC Web' | 'App'): {
  referrer: string;
  sourceCode: string;
} {
  if (typeof window === 'undefined') {
    return { referrer: '직접 접속', sourceCode: 'direct' };
  }

  // 1. URL 파라미터(?src=daangn, ?src=qr, ?from=..., ?utm_source=...) 최우선 판별
  try {
    const params = new URLSearchParams(window.location.search);
    const rawParam =
      params.get('src') || params.get('from') || params.get('utm_source') || '';
    const mapped = mapExplicitSourceTag(rawParam);
    if (mapped) {
      return { referrer: mapped, sourceCode: rawParam.trim().toLowerCase() };
    }
  } catch {}

  const ua = navigator.userAgent.toLowerCase();
  const ref = (document.referrer || '').toLowerCase();

  // 2. 인앱 브라우저 User-Agent 및 HTTP Referrer 판별 (당근마켓 포함)
  if (ua.includes('daangn') || ua.includes('karrot') || ref.includes('daangn') || ref.includes('karrot') || ref.includes('towneers')) {
    return { referrer: '당근마켓', sourceCode: 'daangn' };
  }
  if (ua.includes('kakaotalk') || ref.includes('kakao')) {
    return { referrer: '카카오톡', sourceCode: 'kakao' };
  }
  if (ua.includes('instagram') || ref.includes('instagram')) {
    return { referrer: '인스타그램', sourceCode: 'insta' };
  }
  if (ua.includes('naver') || ref.includes('naver')) {
    return { referrer: '네이버', sourceCode: 'naver' };
  }
  if (ref && ref.includes(window.location.host)) {
    return { referrer: '매장 내부 이동', sourceCode: 'internal' };
  }
  if (ref) {
    try {
      const host = new URL(ref).hostname.replace(/^www\./, '');
      if (host.includes('google')) return { referrer: '구글 검색', sourceCode: 'google' };
      return { referrer: host, sourceCode: 'external' };
    } catch {
      return { referrer: '외부 링크', sourceCode: 'external' };
    }
  }

  // 3. 홈화면에 추가된 단골 앱 아이콘으로 바로 실행한 경우
  if (channel === 'App') {
    return { referrer: '홈화면 앱 실행', sourceCode: 'pwa_app' };
  }

  // 4. 출처 헤더가 비어 있을 때: 첫 방문(기존 QR/직접 주소)과 저장해 둔 탭 재방문을 명확히 구분
  if (visitCount > 1) {
    return { referrer: '저장창 / 직접 재방문', sourceCode: 'reopen' };
  }
  return { referrer: '직접 접속 (QR·주소)', sourceCode: 'direct_first' };
}

function checkIsAdminDevice(targetStoreId: string): boolean {
  try {
    if (localStorage.getItem('hanook_exclude_my_device') === '1') return true;
    if (sessionStorage.getItem('hanook_admin_unlocked') === 'true') return true;
    const rawStore = localStorage.getItem('ssakdaform_current_store');
    if (rawStore) {
      const parsed = JSON.parse(rawStore);
      if (parsed?.store_id === targetStoreId) return true;
    }
  } catch {}
  return false;
}

export async function trackStoreVisit(params: {
  targetStoreId: string;
  pageType: 'store_qr' | 'blog' | 'form';
  path?: string;
}) {
  if (typeof window === 'undefined') return;
  const { targetStoreId, pageType } = params;
  if (!targetStoreId || targetStoreId === 'demo') return;

  // 로컬 개발/미리보기(localhost) 접속은 실제 매장 방문자 통계를 오염시키지 않도록 자동 제외
  const host = window.location.hostname;
  if (host === 'localhost' || host === '127.0.0.1') return;

  const actualPath = params.path || window.location.pathname || '/';

  // 같은 페이지에서 20초 이내 중복 기록 방지 (새로고침/리렌더 방어)
  try {
    const dedupeKey = `ssakdaform_vt_${targetStoreId}_${actualPath}`;
    const lastTs = Number(sessionStorage.getItem(dedupeKey) || '0');
    if (Date.now() - lastTs < 20000) return;
    sessionStorage.setItem(dedupeKey, String(Date.now()));
  } catch {}

  try {
    const visitorId = getOrCreateVisitorId();
    const countKey = `ssakdaform_vc_${targetStoreId}`;
    let visitCount = 1;
    try {
      const prev = Number(localStorage.getItem(countKey) || '0');
      visitCount = prev + 1;
      localStorage.setItem(countKey, String(visitCount));
    } catch {}

    const channel = detectChannel();
    const { referrer, sourceCode } = detectReferrerSource(visitCount, channel);

    const payload: VisitLogData = {
      targetStoreId,
      channel,
      path: actualPath,
      pageType,
      visitCount,
      visitorId,
      referrer,
      sourceCode,
      isAdmin: checkIsAdminDevice(targetStoreId),
      visitedAt: new Date().toISOString(),
    };

    await supabase.from('ssakdaform_responses').insert([
      {
        store_id: '__hq__',
        form_id: '__visit_log__',
        status: '방문',
        data: payload,
      },
    ]);
  } catch {
    // 방문 기록 실패가 고객 화면을 방해하지 않도록 조용히 무시
  }
}
