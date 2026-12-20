"use client";

import CustomerSaleSection from './CustomerSaleSection';
import ShopLinkList from './ShopLinkList';

interface ShopLinkItem {
  title?: string;
  url?: string;
  subtitle?: string;
}

const GRID_COLS: Record<number, string> = {
  1: 'grid-cols-1',
  2: 'grid-cols-2',
  3: 'grid-cols-3',
  4: 'grid-cols-4'
};

// 세일 · 블로그 · 당근마켓 · 택배접수 뱃지 버튼을 한 줄에 나란히 보여주는 공통 영역
// previewMode=true 이면 (간편폼 미리보기용) 클릭해도 알림 구독/이동 없이 모양만 보여줍니다.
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
  const linkCount = (Array.isArray(shopLinks) ? shopLinks : []).filter(
    l => l && l.url && String(l.url).trim() !== '' && !String(l.title || '').includes('택배')
  ).length;
  const total = 1 + linkCount + (showDelivery ? 1 : 0);
  const cols = GRID_COLS[Math.min(Math.max(total, 1), 4)];

  return (
    <div className={`${className} grid ${cols} gap-2`}>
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

      <ShopLinkList links={shopLinks} storeId={storeId} hideDefaultDelivery={true} asBadges />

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
  );
}
