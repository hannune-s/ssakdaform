"use client";

import { usePathname } from 'next/navigation';
import { ChevronRight } from 'lucide-react';
import CustomerSaleSection from './CustomerSaleSection';
import ShopLinkList from './ShopLinkList';

interface ShopLinkItem {
  title?: string;
  url?: string;
  subtitle?: string;
  visible?: boolean;
}

const GRID_COLS: Record<number, string> = {
  1: 'grid-cols-1',
  2: 'grid-cols-2',
  3: 'grid-cols-3',
  4: 'grid-cols-4'
};

function isBlogLink(item: ShopLinkItem): boolean {
  const t = String(item.title || '').toLowerCase();
  const u = String(item.url || '').toLowerCase();
  return (
    t.includes('기록') ||
    t.includes('블로그') ||
    t.includes('이야기') ||
    u.includes('/hanook') ||
    u.includes('blog')
  );
}

function isCarrotLink(item: ShopLinkItem): boolean {
  const t = String(item.title || '').toLowerCase();
  const u = String(item.url || '').toLowerCase();
  return t.includes('당근') || u.includes('daangn') || u.includes('karrot');
}

function resolveLinkTarget(rawUrlInput?: string): {
  href: string;
  pathname: string;
  isInternalForm: boolean;
} {
  const rawUrl = String(rawUrlInput || '').trim();
  if (!rawUrl) return { href: '#', pathname: '', isInternalForm: false };

  try {
    const parsed = new URL(rawUrl, 'https://ssakdaform.local');
    const isFormPath =
      parsed.pathname.startsWith('/f/') || parsed.pathname.startsWith('/form/');
    const isSameAppHost =
      rawUrl.startsWith('/') ||
      parsed.hostname === 'ssakdaform.local' ||
      parsed.hostname === 'localhost' ||
      parsed.hostname === '127.0.0.1' ||
      parsed.hostname.includes('ssakdaform');

    if (isFormPath && isSameAppHost) {
      return {
        href: `${parsed.pathname}${parsed.search}${parsed.hash}`,
        pathname: parsed.pathname.replace(/\/+$/, ''),
        isInternalForm: true
      };
    }
  } catch {}

  const href =
    rawUrl.startsWith('http') || rawUrl.startsWith('/') ? rawUrl : `https://${rawUrl}`;
  return { href, pathname: '', isInternalForm: false };
}

function getWideActionText(title: string): string {
  if (title.includes('예약')) return '예약하기';
  if (title.includes('신청') || title.includes('접수')) return '신청하기';
  if (title.includes('주문')) return '주문하기';
  return '바로가기';
}

// 기본 짧은 뱃지(세일·소식 / 블로그 / 당근마켓 / 택배접수)는 1줄 그리드로 반듯하게 유지하고,
// 간편폼 연결 링크(/f/..., /form/...)나 제목이 긴 행사 링크는 자동으로 가로 1줄 포인트 배너로 분리 표시합니다.
export default function StoreBadgeRow({
  storeId,
  storeName,
  shopLinks,
  showDelivery = true,
  previewMode = false,
  className = 'mb-4'
}: {
  storeId: string;
  storeName: string;
  shopLinks?: ShopLinkItem[];
  showDelivery?: boolean;
  previewMode?: boolean;
  className?: string;
}) {
  const currentPathname = (usePathname() || '').replace(/\/+$/, '');

  const validLinks = (Array.isArray(shopLinks) ? shopLinks : []).filter(l => {
    if (!l || l.visible === false || !l.url || String(l.url).trim() === '') return false;
    const t = String(l.title || '');
    const u = String(l.url || '');
    if (t.includes('택배') || u.includes('delivery-preset')) return false;
    return true;
  });

  const maxInlineCustomSlots = Math.max(0, 4 - 1 - (showDelivery ? 1 : 0));
  const compactBadgeLinks: ShopLinkItem[] = [];
  const wideFeaturedLinks: {
    item: ShopLinkItem;
    href: string;
    isInternalForm: boolean;
    title: string;
    actionText: string;
  }[] = [];

  validLinks.forEach(item => {
    const target = resolveLinkTarget(item.url);
    const blog = isBlogLink(item);
    const carrot = isCarrotLink(item);
    const cleanTitle = String(item.title || '').trim() || '바로가기';
    const compactCharLen = cleanTitle.replace(/\s+/g, '').length;

    const shouldBeWide =
      target.isInternalForm ||
      (!blog && !carrot && compactCharLen > 6) ||
      compactBadgeLinks.length >= maxInlineCustomSlots;

    if (shouldBeWide) {
      // 이미 고객이 해당 간편폼 페이지 안에 들어와 있는 경우에는 자기 자신으로 가는 중복 배너 숨김
      if (!previewMode && target.pathname && currentPathname === target.pathname) {
        return;
      }
      wideFeaturedLinks.push({
        item,
        href: target.href,
        isInternalForm: target.isInternalForm,
        title: cleanTitle,
        actionText: getWideActionText(cleanTitle)
      });
    } else {
      compactBadgeLinks.push(item);
    }
  });

  const totalCompact = 1 + compactBadgeLinks.length + (showDelivery ? 1 : 0);
  const cols = GRID_COLS[Math.min(Math.max(totalCompact, 1), 4)];

  return (
    <div className={`${className} space-y-2`}>
      {/* 1줄 고정 기본 뱃지 영역 (세일·소식 / 블로그 / 당근마켓 / 택배접수) */}
      <div className={`grid ${cols} gap-2`}>
        {previewMode ? (
          <button
            type="button"
            onClick={e => e.preventDefault()}
            className="h-[46px] rounded-xl border border-[#F3B6C4] bg-[#FDE9ED] text-[#9F1D3D] text-[13.5px] font-extrabold tracking-tight flex items-center justify-center shadow-[0_1px_3px_rgba(159,29,61,0.10)]"
          >
            세일·소식
          </button>
        ) : (
          <CustomerSaleSection storeId={storeId} storeName={storeName} badgeMode />
        )}

        <ShopLinkList
          links={compactBadgeLinks}
          storeId={storeId}
          hideDefaultDelivery={true}
          asBadges
        />

        {showDelivery && (
          <a
            href={previewMode ? '#' : `/form/delivery-preset?store=${encodeURIComponent(storeId)}`}
            onClick={previewMode ? e => e.preventDefault() : undefined}
            className="h-[46px] rounded-xl border border-[#B5D6BA] bg-[#E4F1E6] hover:bg-[#D6EAD9] text-[#1F5130] text-[13.5px] font-extrabold tracking-tight shadow-[0_1px_3px_rgba(31,81,48,0.10)] flex items-center justify-center transition-colors active:scale-[0.97]"
          >
            택배접수
          </a>
        )}
      </div>

      {/* 간편폼 연결 링크 및 긴 제목 행사 링크: 글자가 깨지지 않고 한눈에 띄는 가로 1줄 포인트 버튼 */}
      {wideFeaturedLinks.length > 0 && (
        <div className="space-y-2">
          {wideFeaturedLinks.map((feat, idx) => (
            <a
              key={idx}
              href={previewMode ? '#' : feat.href}
              target={previewMode || feat.isInternalForm ? '_self' : '_blank'}
              rel={feat.isInternalForm ? undefined : 'noreferrer'}
              onClick={previewMode ? e => e.preventDefault() : undefined}
              className="w-full min-h-[48px] py-2.5 px-3.5 rounded-xl border border-[#EAA4B8] bg-gradient-to-r from-[#FDE9ED] via-[#FFF1F4] to-[#F6EBFB] hover:from-[#FBDCE3] hover:to-[#EFE0FA] shadow-[0_2px_6px_rgba(159,29,61,0.09)] flex items-center justify-between gap-2.5 transition-all active:scale-[0.99] group"
            >
              <div className="flex items-center gap-2 min-w-0">
                <span className="w-2 h-2 rounded-full bg-[#E11D48] shrink-0" />
                <span className="text-[14px] sm:text-[14.5px] font-black text-[#7A1533] tracking-tight leading-snug break-keep">
                  {feat.title}
                </span>
              </div>
              <span className="px-2.5 py-1 rounded-lg bg-white/95 border border-[#F0B4C4] text-[#9F1D3D] text-[12px] font-extrabold flex items-center gap-0.5 shrink-0 shadow-2xs group-hover:bg-white transition-colors">
                <span>{feat.actionText}</span>
                <ChevronRight className="w-3.5 h-3.5 group-hover:translate-x-0.5 transition-transform" />
              </span>
            </a>
          ))}
        </div>
      )}
    </div>
  );
}
