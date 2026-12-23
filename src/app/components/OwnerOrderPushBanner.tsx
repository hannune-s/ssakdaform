"use client";

import { useEffect, useState } from 'react';
import { Bell, BellRing, BellOff, CheckCircle2, Send, X, Smartphone } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { VAPID_PUBLIC_KEY, urlBase64ToUint8Array } from '@/lib/pushConfig';
import { getLoggedInStore } from '@/lib/storeSession';

interface OwnerOrderPushBannerProps {
  storeId: string;
  storeName?: string;
  onSelectTab?: (tab: string) => void;
}

function playOwnerOrderChime() {
  if (typeof window === 'undefined') return;
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const notes = [587.33, 880, 1174.66]; // D5, A5, D6 (맑은 주문 도착 벨소리)
    notes.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, ctx.currentTime + idx * 0.11);
      gain.gain.setValueAtTime(0.001, ctx.currentTime + idx * 0.11);
      gain.gain.exponentialRampToValueAtTime(0.22, ctx.currentTime + idx * 0.11 + 0.025);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + idx * 0.11 + 0.36);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(ctx.currentTime + idx * 0.11);
      osc.stop(ctx.currentTime + idx * 0.11 + 0.4);
    });
  } catch {}
}

export default function OwnerOrderPushBanner({
  storeId,
  storeName,
  onSelectTab,
}: OwnerOrderPushBannerProps) {
  const [isSubscribed, setIsSubscribed] = useState(false);
  const [isBusy, setIsBusy] = useState(false);
  const [isTesting, setIsTesting] = useState(false);
  const [deviceCount, setDeviceCount] = useState(0);
  const [isAuthorizedOwner, setIsAuthorizedOwner] = useState(false);
  const [isIOS, setIsIOS] = useState(false);
  const [showIosGuide, setShowIosGuide] = useState(false);
  const [liveToast, setLiveToast] = useState<{
    title: string;
    body: string;
    adminTab: string;
  } | null>(null);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const ua = window.navigator.userAgent.toLowerCase();
    setIsIOS(/iphone|ipad|ipod/.test(ua));

    const loggedIn = getLoggedInStore();
    const isLocalPreview =
      (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1') &&
      Boolean(storeId) &&
      storeId !== 'demo';
    const authorized = Boolean(
      (loggedIn && loggedIn.store_id === storeId && storeId !== 'demo') || isLocalPreview
    );
    setIsAuthorizedOwner(authorized);

    if (authorized && storeId && storeId !== 'demo') {
      syncSubscriptionStatus(storeId);
    } else {
      setIsSubscribed(false);
      setDeviceCount(0);
    }
  }, [storeId]);

  useEffect(() => {
    if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;

    const handleSwMessage = (event: MessageEvent) => {
      if (event.data?.type === 'SSAKDAFORM_OPEN_ADMIN_TAB' && event.data?.tab) {
        onSelectTab?.(event.data.tab);
      } else if (event.data?.type === 'SSAKDAFORM_OWNER_ORDER_PUSH') {
        const p = event.data.payload || {};
        if (!p.storeId || p.storeId === storeId) {
          playOwnerOrderChime();
          setLiveToast({
            title: p.title || '🔔 새 접수가 도착했습니다!',
            body: p.body || '접수 내역을 확인해 주세요.',
            adminTab: p.adminTab || 'custom',
          });
        }
      }
    };

    navigator.serviceWorker.addEventListener('message', handleSwMessage);
    return () => {
      navigator.serviceWorker.removeEventListener('message', handleSwMessage);
    };
  }, [storeId, onSelectTab]);

  async function syncSubscriptionStatus(targetStoreId: string) {
    try {
      const { data: rows } = await supabase
        .from('ssakdaform_responses')
        .select('id, data')
        .eq('store_id', '__hq__')
        .eq('form_id', '__owner_order_push_sub__');

      const storeOwnerRows = (rows || []).filter(
        (r: { data?: { storeId?: string; role?: string; enabled?: boolean; endpoint?: string } }) =>
          r.data?.storeId === targetStoreId &&
          r.data?.role === 'owner' &&
          r.data?.enabled !== false &&
          Boolean(r.data?.endpoint)
      );

      const uniqueEndpoints = new Set(
        storeOwnerRows.map((r: { data?: { endpoint?: string } }) => r.data?.endpoint)
      );
      setDeviceCount(uniqueEndpoints.size);

      if (
        typeof window !== 'undefined' &&
        'Notification' in window &&
        Notification.permission === 'granted' &&
        'serviceWorker' in navigator
      ) {
        const reg = await navigator.serviceWorker.getRegistration();
        const sub = await reg?.pushManager?.getSubscription();
        const myEndpoint = sub?.endpoint || '';
        setIsSubscribed(Boolean(myEndpoint && uniqueEndpoints.has(myEndpoint)));
      } else {
        setIsSubscribed(false);
      }
    } catch {
      setIsSubscribed(false);
    }
  }

  const handleEnableOwnerPush = async () => {
    if (!isAuthorizedOwner || !storeId || storeId === 'demo') {
      alert('사장님 계정으로 로그인하신 후 본인 기기에서만 알림을 켤 수 있습니다.');
      return;
    }

    if (typeof window === 'undefined' || !('serviceWorker' in navigator)) {
      alert('이 브라우저는 웹 푸시 알림을 지원하지 않습니다.');
      return;
    }

    if (!('Notification' in window) || !('PushManager' in window)) {
      if (isIOS) {
        setShowIosGuide(true);
        return;
      }
      alert('현재 브라우저에서는 푸시 알림을 지원하지 않습니다. 크롬(Chrome) 또는 엣지(Edge)에서 열어주세요.');
      return;
    }

    setIsBusy(true);
    try {
      const permission = await Notification.requestPermission();
      if (permission !== 'granted') {
        alert(
          '알림 권한이 차단되어 있습니다.\n브라우저 주소창 왼쪽의 설정(자물쇠) 아이콘을 눌러 [알림 → 허용]으로 바꾼 뒤 다시 눌러주세요.'
        );
        setIsBusy(false);
        return;
      }

      let registration = await navigator.serviceWorker.getRegistration();
      if (!registration) {
        registration = await navigator.serviceWorker.register('/sw.js?v=5');
      } else {
        try {
          await navigator.serviceWorker.register('/sw.js?v=5');
          await registration.update();
        } catch {}
      }
      await navigator.serviceWorker.ready;

      let sub = await registration.pushManager.getSubscription();
      if (!sub) {
        sub = await registration.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: urlBase64ToUint8Array(VAPID_PUBLIC_KEY) as unknown as BufferSource,
        });
      }

      if (!sub) {
        throw new Error('푸시 구독 정보를 생성하지 못했습니다.');
      }

      const subJson = sub.toJSON();
      const endpoint = subJson.endpoint || '';
      const isMobileDevice = /android|iphone|ipad|ipod|mobile/i.test(window.navigator.userAgent);
      const deviceLabel = isMobileDevice ? '사장님 휴대폰' : '사장님 PC';

      const { data: existing } = await supabase
        .from('ssakdaform_responses')
        .select('id, data')
        .eq('store_id', '__hq__')
        .eq('form_id', '__owner_order_push_sub__');

      const matchedRow = (existing || []).find(
        (r: { id: string; data?: { storeId?: string; endpoint?: string } }) =>
          r.data?.storeId === storeId && r.data?.endpoint === endpoint
      );

      const recordPayload = {
        storeId,
        storeName: storeName || storeId,
        role: 'owner',
        enabled: true,
        deviceLabel,
        endpoint,
        subscription: subJson,
        updatedAt: new Date().toISOString(),
      };

      if (matchedRow) {
        await supabase
          .from('ssakdaform_responses')
          .update({ data: recordPayload })
          .eq('id', matchedRow.id);
      } else {
        await supabase.from('ssakdaform_responses').insert([
          {
            store_id: '__hq__',
            form_id: '__owner_order_push_sub__',
            status: '사장님알림구독',
            data: recordPayload,
          },
        ]);
      }

      await syncSubscriptionStatus(storeId);
      setIsSubscribed(true);
    } catch (err: unknown) {
      alert('알림 설정 중 오류가 발생했습니다: ' + ((err as Error)?.message || '다시 시도해주세요.'));
    } finally {
      setIsBusy(false);
    }
  };

  const handleDisableOwnerPush = async () => {
    if (!storeId || storeId === 'demo') return;
    setIsBusy(true);
    try {
      if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
        const reg = await navigator.serviceWorker.getRegistration();
        const sub = await reg?.pushManager?.getSubscription();
        const myEndpoint = sub?.endpoint || '';

        if (myEndpoint) {
          const { data: existing } = await supabase
            .from('ssakdaform_responses')
            .select('id, data')
            .eq('store_id', '__hq__')
            .eq('form_id', '__owner_order_push_sub__');

          const targetIds = (existing || [])
            .filter(
              (r: { id: string; data?: { storeId?: string; endpoint?: string } }) =>
                r.data?.storeId === storeId && r.data?.endpoint === myEndpoint
            )
            .map((r: { id: string }) => r.id);

          if (targetIds.length > 0) {
            await supabase.from('ssakdaform_responses').delete().in('id', targetIds);
          }
        }
      }
      setIsSubscribed(false);
      await syncSubscriptionStatus(storeId);
    } catch {
      alert('알림 해제 중 오류가 발생했습니다.');
    } finally {
      setIsBusy(false);
    }
  };

  const handleSendTestAlert = async () => {
    if (!storeId || storeId === 'demo') return;
    setIsTesting(true);
    try {
      const res = await fetch('/api/push/owner-order', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          storeId,
          title: `🔔 [${storeName || storeId}] 사장님 접수 알림 테스트`,
          message:
            '정상 연결되었습니다! 단골등록·사전예약·택배 신청 시 손님에게는 가지 않고 사장님 기기로만 울립니다.',
          url: '/?tab=custom',
          adminTab: 'custom',
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        throw new Error(json?.error || '발송 실패');
      }
      if ((json?.sentCount || 0) === 0) {
        alert('수신된 기기가 없습니다. [이 기기에서 알림 켜기]를 다시 한 번 눌러주세요.');
      }
    } catch (err: unknown) {
      alert('테스트 알림 발송 실패: ' + ((err as Error)?.message || '오류'));
    } finally {
      setIsTesting(false);
    }
  };

  if (!isAuthorizedOwner) {
    return null;
  }

  return (
    <div className="space-y-2.5">
      {/* 실시간 도착 인앱 토스트 배너 (어드민 켜둔 상태일 때 즉시 표시) */}
      {liveToast && (
        <div className="bg-[#3B0764] text-white rounded-2xl px-4 py-3.5 shadow-lg border border-purple-400/40 flex items-center justify-between gap-3 animate-in fade-in slide-in-from-top-2 duration-200">
          <div className="min-w-0 flex-1">
            <p className="text-[13.5px] sm:text-[14px] font-black text-amber-300 truncate">
              {liveToast.title}
            </p>
            <p className="text-[12.5px] text-purple-100 font-semibold mt-0.5 break-keep">
              {liveToast.body}
            </p>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => {
                onSelectTab?.(liveToast.adminTab);
                setLiveToast(null);
              }}
              className="px-3 py-1.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-purple-950 text-xs font-black transition-colors"
            >
              바로 확인
            </button>
            <button
              type="button"
              onClick={() => setLiveToast(null)}
              className="p-1.5 rounded-lg text-purple-200 hover:text-white hover:bg-white/10 transition-colors"
              aria-label="알림 닫기"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* 사장님 전용 실시간 접수 알림 설정 바 */}
      <div
        className={`rounded-2xl px-4 sm:px-5 py-3.5 border transition-all flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
          isSubscribed
            ? 'bg-white border-emerald-200 shadow-2xs'
            : 'bg-amber-50/80 border-amber-200/90 shadow-xs'
        }`}
      >
        <div className="flex items-start sm:items-center gap-3 min-w-0">
          <div
            className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
              isSubscribed
                ? 'bg-emerald-100 text-emerald-700'
                : 'bg-amber-100 text-amber-700'
            }`}
          >
            {isSubscribed ? <BellRing className="w-5 h-5" /> : <Bell className="w-5 h-5" />}
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-[13.5px] sm:text-[14px] font-extrabold text-gray-900">
                {isSubscribed
                  ? '사장님 전용 실시간 접수 알림 켜짐'
                  : '내 휴대폰·PC로 실시간 새 접수 알림 받기'}
              </span>
              <span
                className={`px-2 py-0.5 rounded-full text-[11px] font-extrabold ${
                  isSubscribed
                    ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                    : 'bg-purple-100/80 text-[#5B21B6]'
                }`}
              >
                {isSubscribed
                  ? `사장님 수신 기기 ${Math.max(1, deviceCount)}대`
                  : '사장님 기기 전용 · 손님 발송 제외'}
              </span>
            </div>
            <p className="text-[12px] text-gray-600 font-medium mt-0.5 break-keep">
              {isSubscribed
                ? '단골등록 · 사전예약 · 택배 등 모든 폼 접수가 들어오면 이 기기로 즉시 알림이 울립니다.'
                : '켜두시면 단골등록 · 사전예약 · 택배 신청이 들어올 때 손님에게는 가지 않고 이 기기로만 즉시 알려드립니다.'}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0 self-end sm:self-center">
          {isSubscribed ? (
            <>
              <button
                type="button"
                onClick={handleSendTestAlert}
                disabled={isTesting || isBusy}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-purple-50 hover:bg-purple-100 text-[#5B21B6] border border-purple-200 text-xs font-extrabold transition-colors active:scale-95 disabled:opacity-50"
              >
                <Send className="w-3.5 h-3.5" />
                <span>{isTesting ? '발송 중...' : '테스트 알림'}</span>
              </button>
              <button
                type="button"
                onClick={handleDisableOwnerPush}
                disabled={isBusy}
                className="inline-flex items-center gap-1 px-3 py-2 rounded-xl bg-gray-100 hover:bg-gray-200 text-gray-600 text-xs font-bold transition-colors active:scale-95 disabled:opacity-50"
              >
                <BellOff className="w-3.5 h-3.5" />
                <span>이 기기 끄기</span>
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={handleEnableOwnerPush}
              disabled={isBusy}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#5B21B6] hover:bg-[#4C1D95] text-white text-xs sm:text-[13px] font-extrabold shadow-xs transition-all active:scale-95 disabled:opacity-50"
            >
              <CheckCircle2 className="w-4 h-4 text-amber-300" />
              <span>{isBusy ? '연결 중...' : '이 기기에서 알림 켜기'}</span>
            </button>
          )}
        </div>
      </div>

      {/* 아이폰(iOS) 홈 화면 추가 안내 */}
      {showIosGuide && (
        <div className="p-3.5 rounded-2xl bg-purple-50 border border-purple-200 flex items-start justify-between gap-2.5 text-xs text-purple-950">
          <div className="flex items-start gap-2">
            <Smartphone className="w-4 h-4 text-[#5B21B6] shrink-0 mt-0.5" />
            <p className="font-semibold leading-relaxed break-keep">
              <strong>아이폰(iOS) 안내:</strong> Safari 하단의 <strong>공유(보내기) 버튼 → [홈 화면에 추가]</strong>로 어드민 아이콘을 만든 뒤, 그 아이콘으로 열어서 [알림 켜기]를 누르시면 실시간 알림이 울립니다!
            </p>
          </div>
          <button
            type="button"
            onClick={() => setShowIosGuide(false)}
            className="text-purple-500 hover:text-purple-800 p-0.5"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}
    </div>
  );
}
