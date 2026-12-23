import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT } from '@/lib/pushConfig';

// eslint-disable-next-line @typescript-eslint/no-require-imports
const webpush = require('web-push');

webpush.setVapidDetails(VAPID_SUBJECT, VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY);

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || 'https://placeholder.supabase.co';
const supabaseKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || 'placeholder_key';
const supabase = createClient(supabaseUrl, supabaseKey);

/**
 * 사장님 전용 실시간 접수 알림 발송 API
 * 보안 원칙: 고객 특가 구독 명단('__store_push_sub__')은 절대 조회하지 않으며,
 * 오직 어드민에 로그인한 사장님이 직접 등록한 '__owner_order_push_sub__' 기기로만 발송합니다.
 */
export async function POST(req: Request) {
  try {
    const body = await req.json();
    const { storeId, title, message, url, adminTab } = body;

    if (!storeId || storeId === 'demo') {
      return NextResponse.json({ ok: true, skipped: true, sentCount: 0 });
    }

    const { data: rows, error } = await supabase
      .from('ssakdaform_responses')
      .select('id, data')
      .eq('store_id', '__hq__')
      .eq('form_id', '__owner_order_push_sub__');

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 });
    }

    const ownerSubs = (rows || []).filter(
      (r: {
        id: string;
        data?: {
          storeId?: string;
          role?: string;
          enabled?: boolean;
          subscription?: unknown;
        };
      }) =>
        r.data?.storeId === storeId &&
        r.data?.role === 'owner' &&
        r.data?.enabled !== false &&
        Boolean(r.data?.subscription)
    );

    if (ownerSubs.length === 0) {
      return NextResponse.json({
        ok: true,
        totalOwnerDevices: 0,
        sentCount: 0,
        failedCount: 0,
      });
    }

    const targetTab = adminTab || 'custom';
    const payload = JSON.stringify({
      kind: 'owner_order',
      title: title || '🔔 새로운 접수가 도착했습니다!',
      body: message || '어드민에서 접수 내역을 바로 확인해 주세요.',
      url: url || `/?tab=${encodeURIComponent(targetTab)}`,
      adminTab: targetTab,
      storeId,
      timestamp: Date.now(),
    });

    let sentCount = 0;
    let failedCount = 0;
    const expiredIds: string[] = [];

    const seenEndpoints = new Set<string>();
    const uniqueOwnerSubs = ownerSubs.filter(
      (row: {
        id: string;
        data?: { endpoint?: string; subscription?: { endpoint?: string } };
      }) => {
        const ep = row.data?.endpoint || row.data?.subscription?.endpoint;
        if (!ep || seenEndpoints.has(ep)) return false;
        seenEndpoints.add(ep);
        return true;
      }
    );

    await Promise.all(
      uniqueOwnerSubs.map(async (row: { id: string; data: { subscription: unknown } }) => {
        try {
          await webpush.sendNotification(row.data.subscription, payload);
          sentCount++;
        } catch (err: unknown) {
          failedCount++;
          const statusCode = (err as { statusCode?: number })?.statusCode;
          if (statusCode === 404 || statusCode === 410) {
            expiredIds.push(row.id);
          }
        }
      })
    );

    if (expiredIds.length > 0) {
      await supabase.from('ssakdaform_responses').delete().in('id', expiredIds);
    }

    return NextResponse.json({
      ok: true,
      totalOwnerDevices: uniqueOwnerSubs.length,
      sentCount,
      failedCount,
    });
  } catch (err: unknown) {
    return NextResponse.json(
      { error: (err as Error)?.message || 'Failed to send owner order notifications' },
      { status: 500 }
    );
  }
}
