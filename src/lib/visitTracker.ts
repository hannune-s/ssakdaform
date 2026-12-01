import { supabase } from '@/lib/supabase';

export interface VisitLogData {
  targetStoreId: string;
  channel: 'Mobile Web' | 'PC Web' | 'App';
  path: string;
  pageType: 'store_qr' | 'blog' | 'form';
  visitCount: number;
  visitorId: string;
  referrer: string;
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
  const isMobile = /iphone|ipad|ipod|android|mobile|samsungbrowser|kakaotalk|naver/.test(ua);
  return isMobile ? 'Mobile Web' : 'PC Web';
}

function detectReferrerSource(): string {
  if (typeof window === 'undefined') return 'QR / 직접접속';
  const ua = navigator.userAgent.toLowerCase();
  const ref = (document.referrer || '').toLowerCase();

  if (ua.includes('kakaotalk') || ref.includes('kakao')) return '카카오톡';
  if (ua.includes('instagram') || ref.includes('instagram')) return '인스타그램';
  if (ua.includes('naver') || ref.includes('naver')) return '네이버';
  if (ref && ref.includes(window.location.host)) return '매장 내부 이동';
  if (ref) {
    try {
      return new URL(ref).hostname;
    } catch {
      return '외부 링크';
    }
  }
  return 'QR / 직접접속';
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

    const payload: VisitLogData = {
      targetStoreId,
      channel: detectChannel(),
      path: actualPath,
      pageType,
      visitCount,
      visitorId,
      referrer: detectReferrerSource(),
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
