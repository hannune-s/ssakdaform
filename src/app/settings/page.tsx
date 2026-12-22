"use client";

import { useState, useEffect } from 'react';
import { Save, Plus, Trash2, User, Store, MapPin, Phone, Clock, CalendarX, Search, Globe, ExternalLink, ArrowUp, ArrowDown, Info, Package } from 'lucide-react';
import DaumPostcode from 'react-daum-postcode';
import { supabase } from '@/lib/supabase';
import { parseNumericPrice, formatCommaNumber } from '@/lib/formUtils';
import { getActiveStoreId, getLoggedInStore, setLoggedInStore } from '@/lib/storeSession';

interface EditableDeliveryProduct {
  id: number;
  label: string;
  subLabel: string;
  unitLabel: string;
  unitPrice: string;
  twoPackPrice: string;
}

export default function SettingsPage() {
  const [accounts, setAccounts] = useState([{ bank: '', accountNumber: '', holder: '' }]);
  const [shopLinks, setShopLinks] = useState<{ title: string; url: string; subtitle?: string; visible?: boolean }[]>([
    { title: '', url: '', subtitle: '', visible: true }
  ]);
  const [storeInfo, setStoreInfo] = useState<any>({
    name: '',
    ownerName: '',
    address: '',
    addressDetail: '',
    phone: '',
    hours: '',
    closedDays: '',
    extraNotice: '',
    paymentLink: '',
    showDeliveryButton: true,
    showResumeButton: true
  });
  const [deliveryConfig, setDeliveryConfig] = useState<{
    enabled: boolean;
    shippingFee: string;
    freeShippingMinAmount: string;
    products: EditableDeliveryProduct[];
  }>({
    enabled: false,
    shippingFee: '4000',
    freeShippingMinAmount: '',
    products: [
      { id: 1, label: '', subLabel: '', unitLabel: '팩', unitPrice: '', twoPackPrice: '' }
    ]
  });
  const [isPostcodeOpen, setIsPostcodeOpen] = useState(false);
  const [isSaved, setIsSaved] = useState(false);
  const [isLoading, setIsLoading] = useState(true);

  const handleCompletePostcode = (data: any) => {
    let fullAddress = data.address;
    let extraAddress = '';

    if (data.addressType === 'R') {
      if (data.bname !== '') {
        extraAddress += data.bname;
      }
      if (data.buildingName !== '') {
        extraAddress += extraAddress !== '' ? `, ${data.buildingName}` : data.buildingName;
      }
      fullAddress += extraAddress !== '' ? ` (${extraAddress})` : '';
    }

    setStoreInfo((prev: any) => ({ ...prev, address: fullAddress }));
    setIsPostcodeOpen(false);
  };

  const resolveSettingsStoreId = () => {
    let sid = getActiveStoreId();
    if (typeof window !== 'undefined') {
      const isLocalhost =
        window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1';
      if (isLocalhost) {
        const previewParam = new URLSearchParams(window.location.search).get('previewStore');
        if (previewParam && previewParam.trim()) {
          sid = previewParam.trim();
        }
      }
    }
    return sid;
  };

  useEffect(() => {
    async function loadData() {
      const activeStoreId = resolveSettingsStoreId();
      const loggedIn = getLoggedInStore();

      let initialStore: any = {
        name: loggedIn?.store_name || '',
        ownerName: loggedIn?.owner_name || '',
        address: loggedIn?.address || '',
        phone: loggedIn?.phone || '',
        hours: '',
        closedDays: '',
        paymentLink: '',
        showDeliveryButton: true,
        showResumeButton: true
      };
      let loadedShopLinks: { title: string; url: string; subtitle?: string; visible?: boolean }[] = [];
      let loadedDeliveryConfig: any = null;

      const normalizeLoadedDeliveryCfg = (raw: any) => {
        if (!raw || typeof raw !== 'object') return null;
        const prods: EditableDeliveryProduct[] = Array.isArray(raw.products) && raw.products.length > 0
          ? raw.products.map((p: any, idx: number) => ({
              id: Number(p?.id) || Date.now() + idx,
              label: String(p?.label || ''),
              subLabel: String(p?.subLabel || p?.placeholder || ''),
              unitLabel: String(p?.unitLabel || '팩') || '팩',
              unitPrice: parseNumericPrice(p?.unitPrice) > 0 ? String(parseNumericPrice(p?.unitPrice)) : '',
              twoPackPrice: parseNumericPrice(p?.twoPackPrice) > 0 ? String(parseNumericPrice(p?.twoPackPrice)) : ''
            }))
          : [{ id: 1, label: '', subLabel: '', unitLabel: '팩', unitPrice: '', twoPackPrice: '' }];
        return {
          enabled: Boolean(raw.enabled),
          shippingFee:
            raw.shippingFee !== undefined && raw.shippingFee !== null
              ? String(parseNumericPrice(raw.shippingFee))
              : '4000',
          freeShippingMinAmount:
            parseNumericPrice(raw.freeShippingMinAmount) > 0
              ? String(parseNumericPrice(raw.freeShippingMinAmount))
              : '',
          products: prods
        };
      };

      // 1. DB에서 최신 매장 기본 정보 로드
      const { data: storeRow } = await supabase
        .from('ssakdaform_stores')
        .select('*')
        .eq('store_id', activeStoreId)
        .maybeSingle();

      if (storeRow) {
        initialStore = {
          ...initialStore,
          name: storeRow.store_name || initialStore.name,
          ownerName: storeRow.owner_name || initialStore.ownerName,
          address: storeRow.address || initialStore.address,
          phone: storeRow.phone || initialStore.phone
        };
      }

      // 2. 로컬에 저장된 영업시간/휴무일/쇼핑몰링크 병합
      const savedInfo =
        localStorage.getItem(`ssakdaform_store_details_${activeStoreId}`) ||
        localStorage.getItem('ssakdaform_store_details');
      if (savedInfo) {
        try {
          const parsed = JSON.parse(savedInfo);
          initialStore = {
            ...initialStore,
            hours: parsed.hours || '',
            closedDays: parsed.closedDays || '',
            extraNotice: parsed.extraNotice || '',
            paymentLink: parsed.paymentLink || '',
            name: initialStore.name || parsed.name || parsed.storeName || '',
            ownerName: initialStore.ownerName || parsed.ownerName || '',
            address: initialStore.address || parsed.address || '',
            phone: initialStore.phone || parsed.phone || parsed.contact || '',
            showDeliveryButton: parsed.showDeliveryButton !== false,
            showResumeButton: parsed.showResumeButton !== false
          };
          if (Array.isArray(parsed.shopLinks) && parsed.shopLinks.length > 0) {
            loadedShopLinks = parsed.shopLinks;
          }
          if (parsed.deliveryConfig) {
            loadedDeliveryConfig = normalizeLoadedDeliveryCfg(parsed.deliveryConfig);
          }
        } catch (e) {}
      }

      // 3. Supabase DB에 저장된 매장 확장 정보(영업시간, 휴무일, 쇼핑몰 링크, 택배 상품 설정) 로드
      const { data: metaRows } = await supabase
        .from('ssakdaform_responses')
        .select('*')
        .eq('store_id', '__hq__')
        .eq('form_id', '__store_meta__');

      const myMeta = (metaRows || []).find((r: any) => r.data?.storeId === activeStoreId);
      if (myMeta?.data) {
        initialStore = {
          ...initialStore,
          hours: myMeta.data.hours ?? initialStore.hours,
          closedDays: myMeta.data.closedDays ?? initialStore.closedDays,
          extraNotice: myMeta.data.extraNotice ?? initialStore.extraNotice,
          showDeliveryButton:
            myMeta.data.showDeliveryButton !== undefined
              ? Boolean(myMeta.data.showDeliveryButton)
              : initialStore.showDeliveryButton,
          showResumeButton:
            myMeta.data.showResumeButton !== undefined
              ? Boolean(myMeta.data.showResumeButton)
              : initialStore.showResumeButton
        };
        if (Array.isArray(myMeta.data.shopLinks)) {
          loadedShopLinks = myMeta.data.shopLinks;
        }
        if (myMeta.data.deliveryConfig) {
          loadedDeliveryConfig = normalizeLoadedDeliveryCfg(myMeta.data.deliveryConfig);
        }
      }

      setStoreInfo(initialStore);
      if (loadedShopLinks.length > 0) {
        setShopLinks(loadedShopLinks);
      }
      if (loadedDeliveryConfig) {
        setDeliveryConfig(loadedDeliveryConfig);
      }

      // 4. 현재 로그인된 매장(store_id)의 계좌 목록 불러오기
      const { data } = await supabase
        .from('ssakdaform_store_accounts')
        .select('*')
        .eq('store_id', activeStoreId)
        .order('created_at', { ascending: true });
      
      if (data && data.length > 0) {
        setAccounts(data.map(d => ({ bank: d.bank, accountNumber: d.account_number, holder: d.holder })));
      }
      setIsLoading(false);
    }
    loadData();
  }, []);

  const handleAddAccount = () => {
    if (accounts.length >= 3) {
      alert('계좌는 최대 3개까지 등록 가능합니다.');
      return;
    }
    setAccounts([...accounts, { bank: '', accountNumber: '', holder: '' }]);
  };

  const handleRemoveAccount = (index: number) => {
    const newAccounts = accounts.filter((_, i) => i !== index);
    setAccounts(newAccounts.length > 0 ? newAccounts : [{ bank: '', accountNumber: '', holder: '' }]);
  };

  const handleChange = (index: number, field: string, value: string) => {
    const newAccounts = [...accounts];
    newAccounts[index] = { ...newAccounts[index], [field]: value };
    setAccounts(newAccounts);
  };

  const handleAddShopLink = () => {
    if (shopLinks.length >= 6) {
      alert('쇼핑몰/외부 링크는 최대 6개까지 등록 가능합니다.');
      return;
    }
    setShopLinks([...shopLinks, { title: '', url: '', subtitle: '', visible: true }]);
  };

  const handleRemoveShopLink = (index: number) => {
    const nextLinks = shopLinks.filter((_, i) => i !== index);
    setShopLinks(nextLinks.length > 0 ? nextLinks : [{ title: '', url: '', subtitle: '', visible: true }]);
  };

  const handleShopLinkChange = (index: number, field: 'title' | 'url' | 'subtitle', value: string) => {
    const nextLinks = [...shopLinks];
    nextLinks[index] = { ...nextLinks[index], [field]: value };
    setShopLinks(nextLinks);
  };

  const handleToggleShopLinkVisible = (index: number, checked: boolean) => {
    const nextLinks = [...shopLinks];
    nextLinks[index] = { ...nextLinks[index], visible: checked };
    setShopLinks(nextLinks);
  };

  const handleMoveShopLink = (index: number, direction: 'up' | 'down') => {
    const targetIdx = direction === 'up' ? index - 1 : index + 1;
    if (targetIdx < 0 || targetIdx >= shopLinks.length) return;
    const nextLinks = [...shopLinks];
    const temp = nextLinks[index];
    nextLinks[index] = nextLinks[targetIdx];
    nextLinks[targetIdx] = temp;
    setShopLinks(nextLinks);
  };

  const handleStoreChange = (field: string, value: string) => {
    setStoreInfo({ ...storeInfo, [field]: value });
  };

  const handleAddDeliveryProduct = () => {
    if (deliveryConfig.products.length >= 10) {
      alert('택배 고정 상품은 최대 10개까지 등록 가능합니다.');
      return;
    }
    setDeliveryConfig(prev => ({
      ...prev,
      products: [
        ...prev.products,
        {
          id: Date.now(),
          label: '',
          subLabel: '',
          unitLabel: '팩',
          unitPrice: '',
          twoPackPrice: ''
        }
      ]
    }));
  };

  const handleRemoveDeliveryProduct = (index: number) => {
    setDeliveryConfig(prev => {
      const next = prev.products.filter((_, i) => i !== index);
      return {
        ...prev,
        products:
          next.length > 0
            ? next
            : [{ id: Date.now(), label: '', subLabel: '', unitLabel: '팩', unitPrice: '', twoPackPrice: '' }]
      };
    });
  };

  const handleDeliveryProductChange = (
    index: number,
    field: keyof EditableDeliveryProduct,
    value: string
  ) => {
    setDeliveryConfig(prev => {
      const next = [...prev.products];
      next[index] = {
        ...next[index],
        [field]:
          field === 'unitPrice' || field === 'twoPackPrice'
            ? value.replace(/[^\d]/g, '')
            : value
      };
      return { ...prev, products: next };
    });
  };

  const handleSave = async () => {
    setIsSaved(false);
    const activeStoreId = resolveSettingsStoreId();
    const isLoggedInTarget = getLoggedInStore()?.store_id === activeStoreId;
    const loggedIn = getLoggedInStore();
    const combinedAddress = [String(storeInfo.address || '').trim(), String(storeInfo.addressDetail || '').trim()]
      .filter(Boolean)
      .join(' ');
    const validShopLinks = shopLinks
      .map(l => ({
        title: l.title.trim(),
        url: l.url.trim(),
        subtitle: (l.subtitle || '').trim(),
        visible: l.visible !== false
      }))
      .filter(l => l.url !== '');

    const cleanedDeliveryProducts = deliveryConfig.products
      .map((p, idx) => ({
        id: Number(p.id) || idx + 1,
        label: p.label.trim(),
        subLabel: p.subLabel.trim(),
        unitLabel: (p.unitLabel || '팩').trim() || '팩',
        unitPrice: parseNumericPrice(p.unitPrice),
        twoPackPrice: parseNumericPrice(p.twoPackPrice)
      }))
      .filter(p => p.label !== '' && p.unitPrice > 0);

    if (deliveryConfig.enabled && cleanedDeliveryProducts.length === 0) {
      alert('택배 고정 상품 자동계산을 켜셨습니다. 최소 1개 이상의 상품명과 1개 가격을 입력해 주세요.');
      return;
    }

    const normalizedDeliveryConfig = {
      enabled: Boolean(deliveryConfig.enabled) && cleanedDeliveryProducts.length > 0,
      shippingFee:
        deliveryConfig.shippingFee.trim() === ''
          ? 0
          : parseNumericPrice(deliveryConfig.shippingFee),
      freeShippingMinAmount: parseNumericPrice(deliveryConfig.freeShippingMinAmount),
      products: cleanedDeliveryProducts
    };

    const payloadToSave = {
      ...storeInfo,
      address: combinedAddress,
      addressDetail: '',
      shopLinks: validShopLinks,
      deliveryConfig: normalizedDeliveryConfig
    };
    setStoreInfo(payloadToSave);
    
    // 로컬 스토리지 저장 (매장별 키 + 로그인된 본인 매장일 때만 기본 키 갱신)
    localStorage.setItem(`ssakdaform_store_details_${activeStoreId}`, JSON.stringify(payloadToSave));
    if (isLoggedInTarget || activeStoreId === getActiveStoreId()) {
      localStorage.setItem('ssakdaform_store_details', JSON.stringify(payloadToSave));
    }

    const validAccounts = accounts.filter(acc => acc.bank.trim() !== '' || acc.accountNumber.trim() !== '');
    
    try {
      // 1. ssakdaform_stores 테이블의 매장 기본 정보 업데이트
      const { data: updatedStore } = await supabase
        .from('ssakdaform_stores')
        .update({
          store_name: payloadToSave.name,
          owner_name: payloadToSave.ownerName,
          address: combinedAddress,
          phone: payloadToSave.phone
        })
        .eq('store_id', activeStoreId)
        .select('*')
        .maybeSingle();

      if (isLoggedInTarget && updatedStore) {
        setLoggedInStore(updatedStore);
      } else if (isLoggedInTarget && loggedIn) {
        setLoggedInStore({
          ...loggedIn,
          store_name: payloadToSave.name,
          owner_name: payloadToSave.ownerName,
          address: combinedAddress,
          phone: payloadToSave.phone
        });
      }

      // 2. 매장 확장 메타 정보(영업시간, 휴무일, 쇼핑몰 링크)를 Supabase DB에 저장 (고객 스마트폰에서도 조회되도록)
      const { data: existingMetaRows } = await supabase
        .from('ssakdaform_responses')
        .select('*')
        .eq('store_id', '__hq__')
        .eq('form_id', '__store_meta__');

      const existingMeta = (existingMetaRows || []).find((r: any) => r.data?.storeId === activeStoreId);
      const metaData = {
        ...(existingMeta?.data || {}),
        storeId: activeStoreId,
        hours: payloadToSave.hours || '',
        closedDays: payloadToSave.closedDays || '',
        extraNotice: payloadToSave.extraNotice || '',
        shopLinks: validShopLinks,
        showDeliveryButton: payloadToSave.showDeliveryButton !== false,
        showResumeButton: payloadToSave.showResumeButton !== false,
        deliveryConfig: normalizedDeliveryConfig
      };

      if (existingMeta) {
        await supabase
          .from('ssakdaform_responses')
          .update({ data: metaData })
          .eq('id', existingMeta.id);
      } else {
        await supabase.from('ssakdaform_responses').insert([
          {
            store_id: '__hq__',
            form_id: '__store_meta__',
            status: '저장됨',
            data: metaData
          }
        ]);
      }

      // 3. 현재 매장(store_id)의 기존 계좌만 삭제 후 재등록
      const { error: delError } = await supabase
        .from('ssakdaform_store_accounts')
        .delete()
        .eq('store_id', activeStoreId);

      if (delError) {
        console.error('Delete Error:', delError);
        alert('삭제 오류: ' + delError.message);
        return;
      }
      
      if (validAccounts.length > 0) {
        const { error: insError } = await supabase.from('ssakdaform_store_accounts').insert(
          validAccounts.map(acc => ({
            store_id: activeStoreId,
            bank: acc.bank,
            account_number: acc.accountNumber,
            holder: acc.holder
          }))
        );
        if (insError) {
          console.error('Insert Error:', insError);
          alert('저장 오류: ' + insError.message);
          return;
        }
      }
      
      setIsSaved(true);
      setTimeout(() => setIsSaved(false), 2000);
    } catch (err: any) {
      console.error(err);
      alert('연결 오류: ' + (err.message || '알 수 없는 오류'));
    }
  };

  return (
    <div className="max-w-4xl mx-auto pb-10">
      {/* 1. 가게 정보 설정 */}
      <div className="bg-white rounded-2xl shadow-sm border border-gray-200 overflow-hidden mb-6">
        <div className="p-6 md:p-8">
          <div className="mb-6">
            <h2 className="text-xl font-bold text-gray-900">가게 정보 설정</h2>
            <p className="text-sm text-gray-500 mt-1">고객 화면 상단에 표시될 매장 기본 정보를 입력하세요.</p>
          </div>

          <div className="space-y-4">
            <div>
              <label className="block text-xs font-semibold text-gray-500 mb-1.5">상호명</label>
              <div className="relative">
                <Store className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input 
                  type="text" 
                  value={storeInfo.name}
                  onChange={(e) => handleStoreChange('name', e.target.value)}
                  className="w-full pl-9 pr-4 py-2.5 rounded-lg border border-gray-300 focus:outline-none focus:border-purple-600 focus:ring-1 focus:ring-purple-600 text-sm"
                  placeholder="예) 싹다상점"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-gray-500 mb-1.5">대표자명</label>
              <div className="relative">
                <User className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input 
                  type="text" 
                  value={storeInfo.ownerName || ''}
                  onChange={(e) => handleStoreChange('ownerName', e.target.value)}
                  className="w-full pl-9 pr-4 py-2.5 rounded-lg border border-gray-300 focus:outline-none focus:border-purple-600 focus:ring-1 focus:ring-purple-600 text-sm transition-all"
                  placeholder="예) 홍길동"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-gray-500 mb-1.5">주소</label>
              <div className="space-y-2">
                <div className="flex gap-2">
                  <div className="relative flex-1">
                    <MapPin className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input 
                      type="text" 
                      readOnly
                      onClick={() => setIsPostcodeOpen(true)}
                      value={storeInfo.address}
                      className="w-full pl-9 pr-4 py-2.5 rounded-lg border border-gray-300 bg-white cursor-pointer focus:outline-none focus:border-purple-600 focus:ring-1 focus:ring-purple-600 text-sm"
                      placeholder="클릭하여 매장 주소 검색"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => setIsPostcodeOpen(true)}
                    className="px-3.5 py-2.5 bg-purple-50 hover:bg-purple-100 text-purple-800 border border-purple-200 rounded-lg text-xs font-bold flex items-center gap-1.5 shrink-0 transition-colors"
                  >
                    <Search className="w-3.5 h-3.5" />
                    주소 검색
                  </button>
                </div>
                {storeInfo.address && (
                  <input 
                    type="text" 
                    value={storeInfo.addressDetail || ''}
                    onChange={(e) => handleStoreChange('addressDetail', e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-lg border border-gray-300 focus:outline-none focus:border-purple-600 focus:ring-1 focus:ring-purple-600 text-sm"
                    placeholder="상세 주소를 입력하세요 (예: 1층 102호)"
                  />
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-semibold text-gray-500 mb-1.5">전화번호</label>
                <div className="relative">
                  <Phone className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input 
                    type="text" 
                    value={storeInfo.phone}
                    onChange={(e) => handleStoreChange('phone', e.target.value)}
                    className="w-full pl-9 pr-4 py-2.5 rounded-lg border border-gray-300 focus:outline-none focus:border-purple-600 focus:ring-1 focus:ring-purple-600 text-sm"
                    placeholder="예) 02-1234-5678"
                  />
                </div>
              </div>
              
              <div>
                <label className="block text-xs font-semibold text-gray-500 mb-1.5">영업시간</label>
                <div className="relative">
                  <Clock className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input 
                    type="text" 
                    value={storeInfo.hours}
                    onChange={(e) => handleStoreChange('hours', e.target.value)}
                    className="w-full pl-9 pr-4 py-2.5 rounded-lg border border-gray-300 focus:outline-none focus:border-purple-600 focus:ring-1 focus:ring-purple-600 text-sm"
                    placeholder="예) 09:00 ~ 18:00"
                  />
                </div>
              </div>
              
              <div>
                <label className="block text-xs font-semibold text-gray-500 mb-1.5">휴무일</label>
                <div className="relative">
                  <CalendarX className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input 
                    type="text" 
                    value={storeInfo.closedDays}
                    onChange={(e) => handleStoreChange('closedDays', e.target.value)}
                    className="w-full pl-9 pr-4 py-2.5 rounded-lg border border-gray-300 focus:outline-none focus:border-purple-600 focus:ring-1 focus:ring-purple-600 text-sm"
                    placeholder="예) 매주 일요일"
                  />
                </div>
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-gray-500 mb-1.5">
                기타 안내 (선택 — 고객 화면 &lsquo;가게 정보 보기&rsquo;에 함께 표시됩니다)
              </label>
              <div className="relative">
                <Info className="w-4 h-4 text-gray-400 absolute left-3 top-3.5" />
                <textarea
                  rows={2}
                  value={storeInfo.extraNotice || ''}
                  onChange={(e) => handleStoreChange('extraNotice', e.target.value)}
                  className="w-full pl-9 pr-4 py-2.5 rounded-lg border border-gray-300 focus:outline-none focus:border-purple-600 focus:ring-1 focus:ring-purple-600 text-sm resize-y"
                  placeholder="예) 곰탕 나오는 시간: 오전 11시 / 매장 앞 주차 가능 / 선물세트 사전예약 환영"
                />
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* 2. 계좌 설정 */}
      <div className="bg-white rounded-2xl shadow-sm border border-gray-200 overflow-hidden mb-6">
        <div className="p-6 md:p-8">
          <div className="flex items-center justify-between mb-6">
            <div>
              <h2 className="text-xl font-bold text-gray-900">계좌 설정</h2>
              <p className="text-sm text-gray-500 mt-1">등록된 계좌는 고객 통합 접속 링크 메인 화면에 자동으로 노출됩니다.</p>
            </div>
            <button 
              type="button"
              onClick={handleAddAccount}
              className="flex items-center gap-2 px-4 py-2 bg-gray-100 text-gray-700 rounded-lg hover:bg-gray-200 transition-colors text-sm font-medium shrink-0"
            >
              <Plus className="w-4 h-4" />
              계좌 추가
            </button>
          </div>

          <div className="space-y-3">
            {accounts.map((account, index) => (
              <div key={index} className="p-3 border border-gray-200 rounded-xl bg-gray-50/50 flex flex-row items-end gap-1.5 relative group w-full">
                <div className="w-[25%] shrink-0">
                  <label className="block text-[10px] sm:text-[11px] font-semibold text-gray-500 mb-1">은행명</label>
                  <input 
                    type="text" 
                    value={account.bank}
                    onChange={(e) => handleChange(index, 'bank', e.target.value)}
                    className="w-full px-2 py-2 rounded-md border border-gray-300 focus:outline-none focus:border-purple-600 focus:ring-1 focus:ring-purple-600 text-xs sm:text-sm"
                    placeholder="국민은행"
                  />
                </div>
                
                <div className="flex-1 min-w-0">
                  <label className="block text-[10px] sm:text-[11px] font-semibold text-gray-500 mb-1">계좌번호</label>
                  <input 
                    type="text" 
                    value={account.accountNumber}
                    onChange={(e) => handleChange(index, 'accountNumber', e.target.value)}
                    className="w-full px-2 py-2 rounded-md border border-gray-300 focus:outline-none focus:border-purple-600 focus:ring-1 focus:ring-purple-600 text-xs sm:text-sm font-mono"
                    placeholder="123-456-7890"
                  />
                </div>
                
                <div className="w-[22%] sm:w-[25%] shrink-0">
                  <label className="block text-[10px] sm:text-[11px] font-semibold text-gray-500 mb-1">예금주</label>
                  <input 
                    type="text" 
                    value={account.holder}
                    onChange={(e) => handleChange(index, 'holder', e.target.value)}
                    className="w-full px-2 py-2 rounded-md border border-gray-300 focus:outline-none focus:border-purple-600 focus:ring-1 focus:ring-purple-600 text-xs sm:text-sm"
                    placeholder="홍길동"
                  />
                </div>

                <button 
                  type="button"
                  onClick={() => handleRemoveAccount(index)}
                  className="p-1.5 mb-1 text-gray-400 hover:text-red-500 hover:bg-red-50 rounded-lg transition-colors shrink-0"
                  title="계좌 삭제"
                >
                  <Trash2 className="w-4 h-4 sm:w-5 sm:h-5" />
                </button>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* 3. 쇼핑몰 / 외부 링크 설정 */}
      <div className="bg-white rounded-2xl shadow-sm border border-gray-200 overflow-hidden mb-6">
        <div className="p-6 md:p-8">
          <div className="flex items-center justify-between mb-6 gap-3">
            <div>
              <h2 className="text-xl font-bold text-gray-900">쇼핑몰 / 외부 링크 설정</h2>
              <p className="text-sm text-gray-500 mt-1">
                운영 중인 쇼핑몰(스마트스토어, 자사몰)이나 인스타그램 등의 링크 제목과 주소를 입력하면 고객 화면에 바로가기 버튼이 표시됩니다.
              </p>
            </div>
            <button
              type="button"
              onClick={handleAddShopLink}
              className="flex items-center gap-2 px-4 py-2 bg-gray-100 text-gray-700 rounded-lg hover:bg-gray-200 transition-colors text-sm font-medium shrink-0"
            >
              <Plus className="w-4 h-4" />
              링크 추가
            </button>
          </div>

          {/* 기본 제공 버튼(간편 택배 접수 / 직원채용 이력서) 고객 화면 표시/숨김 설정 */}
          <div className="mb-6 p-4 rounded-2xl bg-purple-50/60 border border-purple-200/80 space-y-3">
            <div>
              <h3 className="text-sm font-extrabold text-purple-950">
                기본 제공 버튼 고객 화면 노출 설정
              </h3>
              <p className="text-xs text-purple-800/80 mt-0.5">
                고객 화면 상단(배송조회 바로 위)에 기본으로 표시되는 [간편 택배 접수]와 [직원채용 이력서] 버튼을 표시하거나 숨길 수 있습니다.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <label className="flex items-center justify-between p-3 rounded-xl bg-white border border-purple-200 cursor-pointer hover:bg-purple-50/40 transition-colors">
                <div>
                  <span className="block text-xs sm:text-[13px] font-extrabold text-gray-900">
                    📦 간편 택배 접수 버튼
                  </span>
                  <span className="block text-[11px] text-gray-500 mt-0.5">
                    {storeInfo.showDeliveryButton !== false ? '현재 고객 화면에 표시됨' : '현재 숨김 상태'}
                  </span>
                </div>
                <input
                  type="checkbox"
                  checked={storeInfo.showDeliveryButton !== false}
                  onChange={e =>
                    setStoreInfo({ ...storeInfo, showDeliveryButton: e.target.checked })
                  }
                  className="w-5 h-5 rounded text-[#5B21B6] focus:ring-[#5B21B6] accent-[#5B21B6] cursor-pointer"
                />
              </label>

              <label className="flex items-center justify-between p-3 rounded-xl bg-white border border-purple-200 cursor-pointer hover:bg-purple-50/40 transition-colors">
                <div>
                  <span className="block text-xs sm:text-[13px] font-extrabold text-gray-900">
                    📋 직원채용 이력서 버튼
                  </span>
                  <span className="block text-[11px] text-gray-500 mt-0.5">
                    {storeInfo.showResumeButton !== false ? '현재 고객 화면에 표시됨' : '현재 숨김 상태'}
                  </span>
                </div>
                <input
                  type="checkbox"
                  checked={storeInfo.showResumeButton !== false}
                  onChange={e =>
                    setStoreInfo({ ...storeInfo, showResumeButton: e.target.checked })
                  }
                  className="w-5 h-5 rounded text-[#5B21B6] focus:ring-[#5B21B6] accent-[#5B21B6] cursor-pointer"
                />
              </label>
            </div>
          </div>

          <div className="space-y-3">
            {shopLinks.map((linkItem, index) => {
              const isVisible = linkItem.visible !== false;
              return (
                <div
                  key={index}
                  className={`p-3.5 sm:p-4 border rounded-xl flex flex-col gap-3 relative group w-full transition-colors ${
                    isVisible
                      ? 'border-gray-200 bg-gray-50/50'
                      : 'border-dashed border-gray-300 bg-gray-100/60'
                  }`}
                >
                  {/* 상단 바: 링크 번호 + 메인화면 표시/숨김 체크박스 + 순서이동/삭제 */}
                  <div className="flex items-center justify-between gap-2 pb-2 border-b border-gray-200/70">
                    <div className="flex items-center gap-2.5 flex-wrap">
                      <span className="text-xs font-extrabold text-gray-700">
                        링크 {index + 1}
                      </span>
                      <label
                        className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border text-xs font-extrabold cursor-pointer select-none transition-colors ${
                          isVisible
                            ? 'bg-purple-50 border-purple-200 text-[#5B21B6] hover:bg-purple-100/70'
                            : 'bg-white border-gray-300 text-gray-500 hover:bg-gray-50'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={isVisible}
                          onChange={(e) => handleToggleShopLinkVisible(index, e.target.checked)}
                          className="w-4 h-4 rounded accent-[#5B21B6] cursor-pointer"
                        />
                        <span>
                          {isVisible ? '메인(고객) 화면에 표시' : '화면에서 숨김 (보관중)'}
                        </span>
                      </label>
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => handleMoveShopLink(index, 'up')}
                        disabled={index === 0}
                        className="p-1.5 text-gray-500 hover:text-purple-700 hover:bg-purple-50 disabled:opacity-30 disabled:hover:bg-transparent rounded-lg transition-colors"
                        title="위로 이동"
                      >
                        <ArrowUp className="w-4 h-4" />
                      </button>

                      <button
                        type="button"
                        onClick={() => handleMoveShopLink(index, 'down')}
                        disabled={index === shopLinks.length - 1}
                        className="p-1.5 text-gray-500 hover:text-purple-700 hover:bg-purple-50 disabled:opacity-30 disabled:hover:bg-transparent rounded-lg transition-colors"
                        title="아래로 이동"
                      >
                        <ArrowDown className="w-4 h-4" />
                      </button>

                      <button
                        type="button"
                        onClick={() => handleRemoveShopLink(index)}
                        className="p-1.5 text-gray-400 hover:text-red-500 hover:bg-red-50 rounded-lg transition-colors"
                        title="링크 삭제"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>

                  <div className={`flex flex-col gap-2.5 ${isVisible ? '' : 'opacity-65'}`}>
                    <div className="flex flex-col sm:flex-row sm:items-end gap-2.5 w-full">
                      <div className="w-full sm:w-[38%] shrink-0">
                        <label className="block text-[11px] font-semibold text-gray-600 mb-1">
                          링크 제목 (고객이 누를 버튼 이름)
                        </label>
                        <input
                          type="text"
                          value={linkItem.title}
                          onChange={(e) => handleShopLinkChange(index, 'title', e.target.value)}
                          className="w-full px-3 py-2 rounded-md border border-gray-300 bg-white focus:outline-none focus:border-purple-600 focus:ring-1 focus:ring-purple-600 text-xs sm:text-sm"
                          placeholder="예) 공식 쇼핑몰 바로가기"
                        />
                      </div>

                      <div className="flex-1 min-w-0">
                        <label className="block text-[11px] font-semibold text-gray-600 mb-1">
                          연결할 인터넷 주소 (URL)
                        </label>
                        <div className="relative">
                          <Globe className="w-4 h-4 text-gray-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                          <input
                            type="text"
                            value={linkItem.url}
                            onChange={(e) => handleShopLinkChange(index, 'url', e.target.value)}
                            className="w-full pl-8 pr-3 py-2 rounded-md border border-gray-300 bg-white focus:outline-none focus:border-purple-600 focus:ring-1 focus:ring-purple-600 text-xs sm:text-sm"
                            placeholder="예) https://smartstore.naver.com/내쇼핑몰"
                          />
                        </div>
                      </div>
                    </div>

                    <div>
                      <label className="block text-[11px] font-semibold text-gray-600 mb-1">
                        소제목 / 안내 문구 (선택 — 비워두면 제목에 맞춰 자동 문구가 표시됩니다)
                      </label>
                      <input
                        type="text"
                        value={linkItem.subtitle || ''}
                        onChange={(e) => handleShopLinkChange(index, 'subtitle', e.target.value)}
                        className="w-full px-3 py-2 rounded-md border border-gray-300 bg-white focus:outline-none focus:border-purple-600 focus:ring-1 focus:ring-purple-600 text-xs sm:text-sm"
                        placeholder="예) 세일·특가 소식을 바로 받는 링크! 득템 기회를 얻으려면 접속 후 홈 화면에 꼭 추가하세요."
                      />
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        <div className="px-6 py-4 bg-gray-50 border-t border-gray-100 flex justify-end">
          <button 
            onClick={handleSave}
            disabled={isLoading}
            className="flex items-center gap-2 px-6 py-2.5 bg-[#5B21B6] text-white rounded-lg hover:bg-[#4C1D95] transition-colors font-semibold shadow-sm"
          >
            {isSaved ? <span className="flex items-center gap-2"><div className="w-4 h-4 rounded-full bg-white/20 flex items-center justify-center">✓</div>저장됨</span> : <><Save className="w-4 h-4" />저장하기</>}
          </button>
        </div>
      </div>

      {/* 4. 택배 접수 전용 상품 & 택배비 설정 */}
      <div id="delivery-config" className="bg-white rounded-2xl shadow-sm border border-gray-200 overflow-hidden mb-6">
        <div className="p-6 md:p-8">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between mb-6 gap-3">
            <div>
              <h2 className="text-xl font-bold text-gray-900 flex items-center gap-2">
                <Package className="w-5 h-5 text-[#5B21B6]" />
                택배 접수 상품 · 택배비 설정
              </h2>
              <p className="text-sm text-gray-500 mt-1">
                켜두시면 [간편한 택배 접수] 화면에서 손님이 상품명을 직접 쓰는 대신, 등록된 상품의 수량만 고르면 묶음 할인가와 택배비가 자동 계산됩니다.
              </p>
            </div>
            <label
              className={`inline-flex items-center gap-2.5 px-4 py-2.5 rounded-xl border-2 cursor-pointer select-none shrink-0 transition-all ${
                deliveryConfig.enabled
                  ? 'bg-purple-50 border-[#5B21B6] text-[#3B0764]'
                  : 'bg-gray-50 border-gray-200 text-gray-600'
              }`}
            >
              <input
                type="checkbox"
                checked={deliveryConfig.enabled}
                onChange={e =>
                  setDeliveryConfig(prev => ({ ...prev, enabled: e.target.checked }))
                }
                className="w-5 h-5 rounded accent-[#5B21B6] cursor-pointer"
              />
              <span className="text-xs sm:text-sm font-extrabold">
                {deliveryConfig.enabled ? '고정 상품 & 금액 자동계산 사용 중' : '사용 안 함 (손님이 상품명 직접 입력)'}
              </span>
            </label>
          </div>

          <div className={`space-y-5 transition-opacity ${deliveryConfig.enabled ? 'opacity-100' : 'opacity-60'}`}>
            {/* 택배비 / 무료배송 기준 */}
            <div className="p-4 rounded-2xl bg-purple-50/50 border border-purple-200/80 grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-extrabold text-purple-950 mb-1.5">
                  기본 택배비 (원)
                </label>
                <input
                  type="text"
                  inputMode="numeric"
                  value={
                    deliveryConfig.shippingFee === '0'
                      ? '0'
                      : formatCommaNumber(deliveryConfig.shippingFee)
                  }
                  onChange={e => {
                    const digits = e.target.value.replace(/[^\d]/g, '');
                    setDeliveryConfig(prev => ({ ...prev, shippingFee: digits }));
                  }}
                  placeholder="예) 4,000 (0 입력 시 택배비 합산 안 함)"
                  className="w-full px-3.5 py-2.5 rounded-lg border border-purple-200 bg-white focus:outline-none focus:border-purple-600 focus:ring-1 focus:ring-purple-600 text-sm font-bold text-gray-900"
                />
                <p className="text-[11px] text-purple-800/80 mt-1">
                  우체국·아이스박스 등 1회 발송 택배비를 입력하세요. (0 입력 시 상품 금액만 계산)
                </p>
              </div>

              <div>
                <label className="block text-xs font-extrabold text-purple-950 mb-1.5">
                  무료배송 기준 상품금액 (선택사항)
                </label>
                <input
                  type="text"
                  inputMode="numeric"
                  value={formatCommaNumber(deliveryConfig.freeShippingMinAmount)}
                  onChange={e => {
                    const digits = e.target.value.replace(/[^\d]/g, '');
                    setDeliveryConfig(prev => ({ ...prev, freeShippingMinAmount: digits }));
                  }}
                  placeholder="비워두면 항상 기본 택배비 부과 (예: 50,000)"
                  className="w-full px-3.5 py-2.5 rounded-lg border border-purple-200 bg-white focus:outline-none focus:border-purple-600 focus:ring-1 focus:ring-purple-600 text-sm font-bold text-gray-900"
                />
                <p className="text-[11px] text-purple-800/80 mt-1">
                  비워두거나 0원이면 수량과 관계없이 기본 택배비가 합산됩니다.
                </p>
              </div>
            </div>

            {/* 택배 상품 목록 */}
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-extrabold text-gray-900">
                  택배 발송 가능 상품 목록 ({deliveryConfig.products.length}개)
                </h3>
                <button
                  type="button"
                  onClick={handleAddDeliveryProduct}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 bg-gray-100 hover:bg-gray-200 text-gray-800 rounded-lg text-xs font-bold transition-colors"
                >
                  <Plus className="w-3.5 h-3.5" />
                  상품 추가
                </button>
              </div>

              {deliveryConfig.products.map((prod, index) => (
                <div
                  key={prod.id || index}
                  className="p-4 border border-gray-200 rounded-xl bg-gray-50/60 space-y-3"
                >
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-extrabold text-[#5B21B6]">
                      택배 상품 {index + 1}
                    </span>
                    <button
                      type="button"
                      onClick={() => handleRemoveDeliveryProduct(index)}
                      className="p-1.5 text-gray-400 hover:text-red-500 hover:bg-red-50 rounded-lg transition-colors"
                      title="상품 삭제"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
                    <div className="sm:col-span-5">
                      <label className="block text-[11px] font-semibold text-gray-600 mb-1">
                        상품명 <span className="text-red-500">*</span>
                      </label>
                      <input
                        type="text"
                        value={prod.label}
                        onChange={e =>
                          handleDeliveryProductChange(index, 'label', e.target.value)
                        }
                        placeholder="예) 한우 육수곰탕"
                        className="w-full px-3 py-2 rounded-md border border-gray-300 bg-white focus:outline-none focus:border-purple-600 text-xs sm:text-sm font-bold"
                      />
                    </div>

                    <div className="sm:col-span-4">
                      <label className="block text-[11px] font-semibold text-gray-600 mb-1">
                        용량·부가 표기 (선택)
                      </label>
                      <input
                        type="text"
                        value={prod.subLabel}
                        onChange={e =>
                          handleDeliveryProductChange(index, 'subLabel', e.target.value)
                        }
                        placeholder="예) 800g 또는 1kg"
                        className="w-full px-3 py-2 rounded-md border border-gray-300 bg-white focus:outline-none focus:border-purple-600 text-xs sm:text-sm"
                      />
                    </div>

                    <div className="sm:col-span-3">
                      <label className="block text-[11px] font-semibold text-gray-600 mb-1">
                        수량 단위
                      </label>
                      <input
                        type="text"
                        value={prod.unitLabel}
                        onChange={e =>
                          handleDeliveryProductChange(index, 'unitLabel', e.target.value)
                        }
                        placeholder="예) 팩, 개"
                        className="w-full px-3 py-2 rounded-md border border-gray-300 bg-white focus:outline-none focus:border-purple-600 text-xs sm:text-sm text-center font-bold"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <div>
                      <label className="block text-[11px] font-semibold text-gray-600 mb-1">
                        1개(단품) 정상가 (원) <span className="text-red-500">*</span>
                      </label>
                      <input
                        type="text"
                        inputMode="numeric"
                        value={formatCommaNumber(prod.unitPrice)}
                        onChange={e =>
                          handleDeliveryProductChange(index, 'unitPrice', e.target.value)
                        }
                        placeholder="예) 4,900"
                        className="w-full px-3 py-2 rounded-md border border-gray-300 bg-white focus:outline-none focus:border-purple-600 text-xs sm:text-sm font-bold"
                      />
                    </div>

                    <div>
                      <label className="block text-[11px] font-semibold text-gray-600 mb-1">
                        2개 묶음 할인가 (선택 — 합계 2개 이상 시 자동 적용)
                      </label>
                      <input
                        type="text"
                        inputMode="numeric"
                        value={formatCommaNumber(prod.twoPackPrice)}
                        onChange={e =>
                          handleDeliveryProductChange(index, 'twoPackPrice', e.target.value)
                        }
                        placeholder="예) 9,000 (할인 없으면 비워두세요)"
                        className="w-full px-3 py-2 rounded-md border border-gray-300 bg-white focus:outline-none focus:border-purple-600 text-xs sm:text-sm font-bold text-[#5B21B6]"
                      />
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>

        <div className="px-6 py-4 bg-gray-50 border-t border-gray-100 flex justify-end">
          <button
            onClick={handleSave}
            disabled={isLoading}
            className="flex items-center gap-2 px-6 py-2.5 bg-[#5B21B6] text-white rounded-lg hover:bg-[#4C1D95] transition-colors font-semibold shadow-sm"
          >
            {isSaved ? (
              <span className="flex items-center gap-2">
                <div className="w-4 h-4 rounded-full bg-white/20 flex items-center justify-center">
                  ✓
                </div>
                저장됨
              </span>
            ) : (
              <>
                <Save className="w-4 h-4" />
                저장하기
              </>
            )}
          </button>
        </div>
      </div>

      {/* 다음(카카오) 우편번호 검색 모달 */}
      {isPostcodeOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
          <div className="bg-white w-full max-w-md rounded-2xl overflow-hidden shadow-2xl flex flex-col">
            <div className="flex justify-between items-center px-4 py-3 border-b border-gray-100 bg-gray-50">
              <h3 className="font-bold text-gray-800">매장 주소 검색</h3>
              <button
                type="button"
                onClick={() => setIsPostcodeOpen(false)}
                className="text-gray-500 hover:text-gray-900 font-bold p-1"
              >
                닫기 ✕
              </button>
            </div>
            <div className="h-[420px] w-full">
              <DaumPostcode onComplete={handleCompletePostcode} style={{ height: '100%' }} />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
