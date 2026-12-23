"use client";

import { useEffect, useRef, useState } from 'react';
import { useParams } from 'next/navigation';
import DaumPostcode from 'react-daum-postcode';
import { CreditCard, Copy, CheckCircle2, Store, MapPin, Phone, Clock, CalendarX, ChevronDown, ChevronUp, User, Camera, Paperclip, X, FileCheck, ShoppingBag, ExternalLink, Plus, Trash2, UserCheck, ChevronRight, Info, Package } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import {
  PricedFieldLike,
  getSmartPlaceholder,
  parseNumericPrice,
  getEffectiveUnitLabel,
  calculatePricedFieldsSummary,
  buildCanonicalFieldOrder
} from '@/lib/formUtils';
import { getActiveStoreId } from '@/lib/storeSession';
import { fetchStoreSubscription, isSubscriptionExpired } from '@/lib/subscriptionUtils';
import ShopLinkList from '@/app/components/ShopLinkList';
import AccountInfoCard from '@/app/components/AccountInfoCard';
import StoreBadgeRow from '@/app/components/StoreBadgeRow';
import CustomerLookupSection from '@/app/components/CustomerLookupSection';
import CustomerSaleSection from '@/app/components/CustomerSaleSection';
import SmartOwnerMessage from '@/app/components/SmartOwnerMessage';
import {
  PricedQuantityControl,
  PricedTotalDepositBox
} from '@/app/components/PricedFieldWidgets';
import { trackStoreVisit } from '@/lib/visitTracker';

export default function CustomerFormPage({
  overrideStoreId,
  overrideFormCode
}: {
  overrideStoreId?: string;
  overrideFormCode?: string;
} = {}) {
  const params = useParams();
  // /f/[storeId]/[code] 경로, /store/[slug] 대표 폼, 기존 /form/[id]?store=[storeId] 경로를 모두 완벽 호환 지원
  const paramStoreId =
    overrideStoreId ||
    (params?.storeId ? decodeURIComponent(params.storeId as string) : null) ||
    (params?.slug ? decodeURIComponent(params.slug as string) : null);
  const id = decodeURIComponent(
    overrideFormCode || ((params?.code || params?.id) as string) || '1'
  );

  const [data, setData] = useState<any>(null);
  const [actualFormId, setActualFormId] = useState<string>(id);
  const [accounts, setAccounts] = useState<any[]>([]);
  const [copiedAccount, setCopiedAccount] = useState<string | null>(null);
  const [storeInfo, setStoreInfo] = useState<any>(null);
  const [isStoreInfoOpen, setIsStoreInfoOpen] = useState(false);
  const [targetStoreId, setTargetStoreId] = useState<string>(paramStoreId || 'demo');
  const [isLinkSuspended, setIsLinkSuspended] = useState(false);
  
  // 주소 검색 모달 관련 상태
  const [isPostcodeOpen, setIsPostcodeOpen] = useState(false);
  const [currentAddressFieldId, setCurrentAddressFieldId] = useState<number | null>(null);
  const [addressValues, setAddressValues] = useState<Record<number, string>>({});
  const [timeValues, setTimeValues] = useState<Record<number, { ampm: string, hour: string, minute: string }>>({});
  
  // 사진 및 첨부파일 (Base64 Data URL) 상태
  const [fileValues, setFileValues] = useState<Record<string, string>>({});
  const [fileNames, setFileNames] = useState<Record<string, string>>({});

  // 가격 설정된 수량 항목들의 선택 수량 상태 (field.id -> 수량)
  const [itemQuantities, setItemQuantities] = useState<Record<number, number>>({});

  // 간편 택배 접수 (delivery-preset) 전용: 주문 상품(상품명+수량) 및 결제 방식(매장결제완료 vs 계좌이체/입금자명) 상태
  const [deliveryItems, setDeliveryItems] = useState<{ name: string; qty: string }[]>([
    { name: '', qty: '1' }
  ]);
  const [deliveryProductQuantities, setDeliveryProductQuantities] = useState<Record<number, number>>({});
  const [deliveryPaymentType, setDeliveryPaymentType] = useState<'card_done' | 'bank_transfer'>('card_done');
  const deliveryPaymentTouchedRef = useRef(false);
  const [deliveryDepositor, setDeliveryDepositor] = useState('');

  const handleDeliveryItemChange = (index: number, field: 'name' | 'qty', value: string) => {
    setDeliveryItems(prev => {
      const next = [...prev];
      next[index] = { ...next[index], [field]: value };
      return next;
    });
  };

  const handleAddDeliveryItem = () => {
    if (deliveryItems.length >= 5) return;
    setDeliveryItems(prev => [...prev, { name: '', qty: '1' }]);
  };

  const handleRemoveDeliveryItem = (index: number) => {
    setDeliveryItems(prev => {
      const next = prev.filter((_, i) => i !== index);
      return next.length > 0 ? next : [{ name: '', qty: '1' }];
    });
  };
  
  const handleTimeChange = (fieldId: number, part: 'ampm' | 'hour' | 'minute', value: string) => {
    setTimeValues(prev => ({
      ...prev,
      [fieldId]: {
        ampm: prev[fieldId]?.ampm || '오후',
        hour: prev[fieldId]?.hour || '12',
        minute: prev[fieldId]?.minute || '00',
        [part]: value
      }
    }));
  };

  // 이미지 파일을 가볍게 리사이징하여 Base64 Data URL로 변환하는 함수
  const handleFileUpload = (fieldLabel: string, e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setFileNames(prev => ({ ...prev, [fieldLabel]: file.name }));

    if (file.type.startsWith('image/')) {
      const reader = new FileReader();
      reader.onload = (event) => {
        const img = new Image();
        img.onload = () => {
          const canvas = document.createElement('canvas');
          const maxDim = 700;
          let width = img.width;
          let height = img.height;

          if (width > height && width > maxDim) {
            height = Math.round((height * maxDim) / width);
            width = maxDim;
          } else if (height > maxDim) {
            width = Math.round((width * maxDim) / height);
            height = maxDim;
          }

          canvas.width = width;
          canvas.height = height;
          const ctx = canvas.getContext('2d');
          if (ctx) {
            ctx.drawImage(img, 0, 0, width, height);
            const compressedDataUrl = canvas.toDataURL('image/jpeg', 0.8);
            setFileValues(prev => ({ ...prev, [fieldLabel]: compressedDataUrl }));
          }
        };
        img.src = event.target?.result as string;
      };
      reader.readAsDataURL(file);
    } else {
      if (file.size > 2 * 1024 * 1024) {
        alert('파일 크기는 2MB 이하로 첨부해주세요.');
        e.target.value = '';
        return;
      }
      const reader = new FileReader();
      reader.onload = (event) => {
        setFileValues(prev => ({
          ...prev,
          [fieldLabel]: event.target?.result as string
        }));
      };
      reader.readAsDataURL(file);
    }
  };

  const clearFile = (fieldLabel: string) => {
    setFileValues(prev => {
      const next = { ...prev };
      delete next[fieldLabel];
      return next;
    });
    setFileNames(prev => {
      const next = { ...prev };
      delete next[fieldLabel];
      return next;
    });
  };

  useEffect(() => {
    const paramsObj = new URLSearchParams(window.location.search);
    const pathMatch = window.location.pathname.match(/^\/f\/([^/]+)\/([^/]+)/);
    const pathStoreId = pathMatch ? decodeURIComponent(pathMatch[1]) : null;
    const pathCode = pathMatch ? decodeURIComponent(pathMatch[2]) : null;
    const resolvedStoreId = paramStoreId || pathStoreId || paramsObj.get('store') || getActiveStoreId() || 'demo';
    const resolvedId = id || pathCode || '';
    setTargetStoreId(resolvedStoreId);
    setActualFormId(resolvedId);

    // 고객 접속 통계 자동 기록 (QR 매장 통합 링크 / 간편폼 / 택배·이력서 폼)
    const currentPath = window.location.pathname || '/';
    const pageType =
      currentPath.startsWith('/store/') || currentPath.startsWith('/f/')
        ? 'store_qr'
        : 'form';
    trackStoreVisit({
      targetStoreId: resolvedStoreId,
      pageType,
      path: currentPath,
    });

    const findMatchingCustomForm = (forms: any[], codeOrId: string) => {
      if (!Array.isArray(forms) || forms.length === 0) return null;
      // 0. '__main__' 요청인 경우 대표 폼(isMain: true) 또는 첫 번째 폼 반환
      if (codeOrId === '__main__') {
        return forms.find((f: any) => f && f.isMain) || forms[0];
      }
      // 1. id 또는 shortCode 직접 일치 확인
      const direct = forms.find(
        (f: any) => String(f.id) === codeOrId || (f.shortCode && String(f.shortCode) === codeOrId)
      );
      if (direct) return direct;
      // 2. 숫자 코드(예: "1", "2", "3")인 경우 해당 순번(1-based index)의 폼 매칭 (기존 생성된 폼도 즉시 호환)
      if (/^\d+$/.test(codeOrId)) {
        const idx = parseInt(codeOrId, 10) - 1;
        if (idx >= 0 && idx < forms.length) {
          return forms[idx];
        }
      }
      return forms.find((f: any) => f && f.isMain) || forms[0];
    };

    const isPresetForm =
      id === 'delivery-preset' ||
      id === 'reservation-preset' ||
      id === 'order-preset' ||
      id === 'resume-preset';

    async function loadStoreAndAccounts() {
      let resolvedInfo: any = null;
      let dbMatchedForm: any = null;

      const { data: storeRow } = await supabase
        .from('ssakdaform_stores')
        .select('*')
        .eq('store_id', resolvedStoreId)
        .maybeSingle();

      const subInfo = await fetchStoreSubscription(resolvedStoreId, storeRow?.created_at);
      setIsLinkSuspended(isSubscriptionExpired(subInfo, resolvedStoreId));

      if (storeRow) {
        resolvedInfo = {
          name: storeRow.store_name,
          ownerName: storeRow.owner_name,
          address: storeRow.address,
          phone: storeRow.phone,
          hours: '',
          closedDays: '',
          paymentLink: ''
        };
        if (!isPresetForm && Array.isArray(storeRow.custom_forms)) {
          dbMatchedForm = findMatchingCustomForm(storeRow.custom_forms, resolvedId);
          if (dbMatchedForm) {
            setData(dbMatchedForm);
            if (dbMatchedForm.id) setActualFormId(dbMatchedForm.id);
          }
        }
      }

      const savedStoreInfo =
        localStorage.getItem(`ssakdaform_store_details_${resolvedStoreId}`) ||
        (resolvedStoreId === getActiveStoreId() ? localStorage.getItem('ssakdaform_store_details') : null);
      if (savedStoreInfo) {
        try {
          const parsed = JSON.parse(savedStoreInfo);
          resolvedInfo = {
            ...parsed,
            ...(resolvedInfo || {}),
            name: resolvedInfo?.name || parsed.name || parsed.storeName || '',
            ownerName: resolvedInfo?.ownerName || parsed.ownerName || '',
            address: resolvedInfo?.address || parsed.address || '',
            phone: resolvedInfo?.phone || parsed.phone || parsed.contact || '',
            hours: parsed.hours || resolvedInfo?.hours || '',
            closedDays: parsed.closedDays || resolvedInfo?.closedDays || '',
            extraNotice: parsed.extraNotice || resolvedInfo?.extraNotice || '',
            paymentLink: parsed.paymentLink || resolvedInfo?.paymentLink || '',
            shopLinks: Array.isArray(parsed.shopLinks) ? parsed.shopLinks : [],
            showDeliveryButton: parsed.showDeliveryButton !== false,
            showResumeButton: parsed.showResumeButton !== false,
            deliveryConfig: parsed.deliveryConfig || resolvedInfo?.deliveryConfig || null
          };
        } catch (e) {}
      }

      const { data: metaRows } = await supabase
        .from('ssakdaform_responses')
        .select('*')
        .eq('store_id', '__hq__')
        .eq('form_id', '__store_meta__')
        .order('submitted_at', { ascending: false });

      const storeMeta = (metaRows || []).find((r: any) => r.data?.storeId === resolvedStoreId);
      if (storeMeta?.data) {
        resolvedInfo = {
          ...(resolvedInfo || {}),
          hours: storeMeta.data.hours || resolvedInfo?.hours || '',
          closedDays: storeMeta.data.closedDays || resolvedInfo?.closedDays || '',
          extraNotice: storeMeta.data.extraNotice || resolvedInfo?.extraNotice || '',
          shopLinks: Array.isArray(storeMeta.data.shopLinks)
            ? storeMeta.data.shopLinks
            : (resolvedInfo?.shopLinks || []),
          showDeliveryButton:
            storeMeta.data.showDeliveryButton !== undefined
              ? Boolean(storeMeta.data.showDeliveryButton)
              : resolvedInfo?.showDeliveryButton !== false,
          showResumeButton:
            storeMeta.data.showResumeButton !== undefined
              ? Boolean(storeMeta.data.showResumeButton)
              : resolvedInfo?.showResumeButton !== false,
          deliveryConfig:
            storeMeta.data.deliveryConfig !== undefined
              ? storeMeta.data.deliveryConfig
              : (resolvedInfo?.deliveryConfig || null)
        };
      }

      if (
        id === 'delivery-preset' &&
        resolvedInfo?.deliveryConfig?.enabled &&
        Array.isArray(resolvedInfo?.deliveryConfig?.products) &&
        resolvedInfo.deliveryConfig.products.some(
          (p: any) => String(p?.label || '').trim() !== '' && parseNumericPrice(p?.unitPrice) > 0
        )
      ) {
        setDeliveryPaymentType(prev => (deliveryPaymentTouchedRef.current ? prev : 'bank_transfer'));
      }

      if (!resolvedInfo) {
        resolvedInfo = {
          name: '싹다 데모 매장',
          ownerName: '홍길동',
          address: '서울시 서초구 (데모 주소)',
          phone: '010-1234-5678',
          hours: '09:00 ~ 18:00',
          closedDays: '일요일',
          paymentLink: ''
        };
      }
      setStoreInfo(resolvedInfo);

      const { data: accData } = await supabase
        .from('ssakdaform_store_accounts')
        .select('*')
        .eq('store_id', resolvedStoreId)
        .order('created_at', { ascending: true });
      if (accData && accData.length > 0) {
        setAccounts(accData.map(d => ({ bank: d.bank, accountNumber: d.account_number, holder: d.holder })));
      } else {
        setAccounts([]);
      }

      // 커스텀 폼인데 DB에서 못 찾은 경우 로컬 스토리지 및 초안에서 보조 탐색
      if (!isPresetForm && !dbMatchedForm) {
        const localRaw =
          localStorage.getItem(`ssakdaform_custom_forms_${resolvedStoreId}`) ||
          localStorage.getItem('ssakdaform_custom_forms');
        if (localRaw) {
          try {
            const localForms = JSON.parse(localRaw);
            const localFound = findMatchingCustomForm(localForms, resolvedId);
            if (localFound) {
              setData(localFound);
              if (localFound.id) setActualFormId(localFound.id);
              return;
            }
          } catch {}
        }

        const storedDraft =
          localStorage.getItem(`ssakdaform_draft_${resolvedStoreId}`) ||
          localStorage.getItem('ssakdaform_draft');
        if (storedDraft) {
          setData(JSON.parse(storedDraft));
        } else {
          setData({
            storeName: resolvedInfo?.name || '데모 스토어',
            formTitle: '고객용 신청서',
            fields: [
              { id: 1, type: 'text', label: '이름', placeholder: '이름을 입력하세요', required: true },
              { id: 2, type: 'phone', label: '연락처', placeholder: '010-0000-0000', required: true }
            ]
          });
        }
      }
    }
    loadStoreAndAccounts();

    if (!isPresetForm) {
      const localRaw =
        localStorage.getItem(`ssakdaform_custom_forms_${resolvedStoreId}`) ||
        localStorage.getItem('ssakdaform_custom_forms');
      if (localRaw) {
        try {
          const forms = JSON.parse(localRaw);
          const foundForm = findMatchingCustomForm(forms, id);
          if (foundForm) {
            setData(foundForm);
            if (foundForm.id) setActualFormId(foundForm.id);
            return;
          }
        } catch {}
      }
      return;
    }

    if (id === 'delivery-preset') {
      setData({
        storeName: '내 매장 이름 (기본 설정)',
        formTitle: '간편한 택배 접수',
        fields: [
          { id: 1, type: 'text', label: '보내는 분 - 이름', placeholder: '이름을 입력하세요', required: true },
          { id: 2, type: 'phone', label: '보내는 분 - 연락처', placeholder: '010-0000-0000', required: true },
          { id: 4, type: 'text', label: '받는 분 - 이름', placeholder: '이름을 입력하세요', required: true },
          { id: 5, type: 'phone', label: '받는 분 - 연락처', placeholder: '010-0000-0000', required: true },
          { id: 6, type: 'address', label: '받는 분 - 주소', placeholder: '주소를 검색해주세요', required: true },
          { id: 7, type: 'text', label: '배송 기사님께 남길 말씀', placeholder: '예: 문 앞에 놓고 문자 부탁드립니다.', required: false },
          { id: 8, type: 'textarea', label: '기타 전달하고 싶은 내용', placeholder: '사장님께 전달하실 기타 요청사항을 자유롭게 적어주세요.', required: false }
        ]
      });
      return;
    } else if (id === 'reservation-preset') {
      setData({
        storeName: '내 매장 이름 (기본 설정)',
        formTitle: '간편한 매장 예약 신청',
        formDescription: '원활한 매장 운영과 정성스러운 준비를 위해 예약 시간을 꼭 지켜주시기 바랍니다.\n부득이하게 방문이 어렵거나 일정이 변경될 경우, 노쇼(No-Show) 방지를 위해 반드시 매장으로 미리 연락 부탁드립니다.',
        fields: [
          { id: 1, type: 'text', label: '예약자 이름', placeholder: '이름을 입력하세요', required: true },
          { id: 2, type: 'phone', label: '연락처', placeholder: '010-0000-0000', required: true },
          { id: 3, type: 'date', label: '예약 날짜', placeholder: '날짜를 선택해주세요', required: true },
          { id: 4, type: 'time', label: '예약 시간', placeholder: '시간을 선택해주세요', required: true },
          { id: 5, type: 'text', label: '방문 인원', placeholder: '예: 성인 2명, 아이 1명', required: true },
          { id: 6, type: 'textarea', label: '기타 전달하고 싶은 내용', placeholder: '매장에 미리 요청하실 사항이나 알러지 정보 등을 자유롭게 적어주세요.', required: false }
        ]
      });
      return;
    } else if (id === 'order-preset') {
      const today = new Date();
      const todayStr = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
      
      setData({
        storeName: '내 매장 이름 (기본 설정)',
        formTitle: '간편한 상품 주문서',
        fields: [
          { id: 1, type: 'date', label: '주문 날짜', defaultValue: todayStr, required: true },
          { id: 2, type: 'textarea', label: '상품명', placeholder: '주문하실 상품명, 수량, 옵션 등을 자유롭게 적어주세요', required: true },
          { id: 3, type: 'text', label: '고객명', placeholder: '주문자 성함을 입력하세요', required: true },
          { id: 4, type: 'phone', label: '연락처', placeholder: '010-0000-0000', required: true },
          { id: 5, type: 'address', label: '배송지 주소', placeholder: '클릭하여 배송지 검색', required: true },
          { id: 6, type: 'text', label: '입금자명', placeholder: '입금하실 분의 성함을 입력하세요', required: true },
          { id: 7, type: 'textarea', label: '기타 전달 내용', placeholder: '배송 메시지 등 기타 요청사항을 적어주세요', required: false }
        ]
      });
      return;
    } else if (id === 'resume-preset') {
      setData({
        storeName: '내 매장 이름 (기본 설정)',
        formTitle: '직원채용 간편이력서',
        formDescription: '지원해주셔서 감사합니다. 작성해 제출해주시면 확인 후 연락드리겠습니다.\n• 사진 첨부는 선택사항(생략 가능)이며, 첨부하실 경우 얼굴 확인이 가능한 편한 사진으로 올려주셔도 됩니다.\n• 보건증 등 증빙서류 첨부가 어려우신 경우, 추후 방문 시 종이서류로 직접 확인시켜 주셔도 됩니다.',
        fields: [
          { id: 1, type: 'photo', label: '사진 (선택)', placeholder: '사진 첨부는 선택사항입니다 (생략 가능)', required: false },
          { id: 2, type: 'text', label: '이름', placeholder: '지원자 성함을 입력하세요', required: true },
          { id: 3, type: 'phone', label: '연락처', placeholder: '010-0000-0000', required: true },
          { id: 4, type: 'address', label: '주소', placeholder: '클릭하여 거주지 주소 검색', required: true },
          { id: 5, type: 'text', label: '지원파트', placeholder: '예: 홀서빙, 주방, 카운터, 배달, 오픈/마감 등', required: true },
          { id: 6, type: 'text', label: '근무가능시간', placeholder: '예: 오전(09~15시), 오후(18~23시), 풀타임, 시간협의 등', required: true },
          { id: 7, type: 'text', label: '근무가능요일', placeholder: '예: 평일(월~금), 주말(토·일), 주 5일, 요일협의 등', required: true },
          { id: 8, type: 'textarea', label: '관련업종경력유무', placeholder: '예: 유 (음식점 홀서빙 1년, 카페 6개월) / 무 (신입이지만 성실히 배우겠습니다)', required: true },
          { id: 9, type: 'textarea', label: '간단한 소개 또는 각오', placeholder: '간단한 자기소개나 근무 각오를 자유롭게 적어주세요.', required: true },
          { id: 10, type: 'file', label: '증빙서류 (보건증 등 파일첨부)', placeholder: '보건증, 자격증 등 관련 서류 사진이나 파일을 첨부해주세요 (선택)', required: false }
        ]
      });
      return;
    }

    const stored = localStorage.getItem('ssakdaform_draft');
    if (stored) {
      setData(JSON.parse(stored));
    } else {
      setData({
        storeName: '데모 스토어',
        formTitle: '고객용 폼 데모 화면',
        fields: [
          { id: 1, type: 'text', label: '이름', placeholder: '이름을 입력하세요', required: true },
          { id: 2, type: 'phone', label: '연락처', placeholder: '010-0000-0000', required: true }
        ]
      });
    }
  }, [id, paramStoreId]);

  if (isLinkSuspended) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#F9F9F8] p-4">
        <div className="bg-white rounded-3xl p-8 max-w-md w-full border border-amber-200 shadow-lg text-center space-y-4">
          <div className="w-16 h-16 rounded-2xl bg-amber-50 border border-amber-200 text-amber-600 flex items-center justify-center mx-auto">
            <Store className="w-8 h-8" />
          </div>
          <h2 className="text-xl font-extrabold text-gray-900">현재 온라인 접수 기간이 아닙니다</h2>
          <p className="text-[14px] text-gray-600 leading-relaxed break-keep">
            현재 해당 매장의 온라인 신청서 접수가 일시 중지된 상태입니다.<br />
            기존에 신청하신 내역이나 배송(송장번호) 조회는 매장 홈에서 확인하실 수 있습니다.
          </p>
          <a
            href={`/store/${encodeURIComponent(targetStoreId)}`}
            className="inline-flex items-center justify-center w-full py-3.5 bg-indigo-600 hover:bg-indigo-700 text-white font-bold rounded-xl transition-colors text-[14px]"
          >
            매장 홈 (기존 접수/배송 조회) 이동
          </a>
        </div>
      </div>
    );
  }

  if (!data) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#F9F9F8]">
        <div className="text-stone-500 font-medium animate-pulse">폼 데이터를 불러오는 중입니다...</div>
      </div>
    );
  }

  const handleComplete = (data: any) => {
    let fullAddress = data.address;
    let extraAddress = '';

    if (data.addressType === 'R') {
      if (data.bname !== '') {
        extraAddress += data.bname;
      }
      if (data.buildingName !== '') {
        extraAddress += (extraAddress !== '' ? `, ${data.buildingName}` : data.buildingName);
      }
      fullAddress += (extraAddress !== '' ? ` (${extraAddress})` : '');
    }

    if (currentAddressFieldId !== null) {
      setAddressValues(prev => ({
        ...prev,
        [currentAddressFieldId]: fullAddress
      }));
    }
    setIsPostcodeOpen(false);
  };

  const openPostcode = (fieldId: number) => {
    setCurrentAddressFieldId(fieldId);
    setIsPostcodeOpen(true);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    
    const formData = new FormData(e.currentTarget as HTMLFormElement);
    const dataObj: Record<string, any> = {};
    
    formData.forEach((value, key) => {
      // 주소 필드의 경우 "라벨명"과 "라벨명 - 상세주소"를 합쳐서 하나로 만듦
      if (key.includes(' - 상세주소')) {
        const mainKey = key.replace(' - 상세주소', '');
        if (dataObj[mainKey]) {
          dataObj[mainKey] = `${dataObj[mainKey]} ${value.toString()}`;
        }
      } else {
        dataObj[key] = value.toString();
      }
    });

    // 첨부된 사진 및 파일 데이터 병합
    Object.entries(fileValues).forEach(([label, dataUrl]) => {
      if (dataUrl) {
        dataObj[label] = dataUrl;
      }
    });

    // 가격 자동계산 항목이 있는 폼인 경우: 최소 1개 이상 선택 확인 & 총 입금 금액 자동 기록
    const priceSummary = calculatePricedFieldsSummary(data?.fields || [], itemQuantities);
    if (priceSummary.hasPricedFields) {
      if (priceSummary.totalQty <= 0) {
        alert('주문(예약)하실 상품 수량을 최소 1개 이상 선택해 주세요.');
        return;
      }
      const unitStr = getEffectiveUnitLabel(priceSummary.pricedFields[0]);
      dataObj['총 입금 금액'] =
        priceSummary.savedAmount > 0
          ? `${priceSummary.finalTotal.toLocaleString('ko-KR')}원 (총 ${priceSummary.totalQty}${unitStr} · 묶음할인 적용)`
          : `${priceSummary.finalTotal.toLocaleString('ko-KR')}원 (총 ${priceSummary.totalQty}${unitStr})`;
    }

    // 간편 택배 접수 (delivery-preset)인 경우: 상품명, 수량, 결제금액, 결제확인/입금자명 병합
    if (id === 'delivery-preset') {
      const rawDeliveryCfg = storeInfo?.deliveryConfig;
      const fixedProducts: (PricedFieldLike & { subLabel?: string })[] =
        rawDeliveryCfg?.enabled && Array.isArray(rawDeliveryCfg?.products)
          ? rawDeliveryCfg.products
              .filter(
                (p: any) =>
                  String(p?.label || '').trim() !== '' && parseNumericPrice(p?.unitPrice) > 0
              )
              .map((p: any, idx: number) => ({
                id: Number(p.id) || idx + 1,
                label: String(p.label).trim(),
                subLabel: String(p.subLabel || p.placeholder || '').trim(),
                unitLabel: String(p.unitLabel || '팩').trim() || '팩',
                unitPrice: parseNumericPrice(p.unitPrice),
                twoPackPrice: parseNumericPrice(p.twoPackPrice)
              }))
          : [];

      if (fixedProducts.length > 0) {
        const fixedSummary = calculatePricedFieldsSummary(
          fixedProducts,
          deliveryProductQuantities
        );
        if (fixedSummary.totalQty <= 0) {
          alert('주문(발송)하실 상품 수량을 최소 1개 이상 선택해 주세요.');
          return;
        }
        if (deliveryPaymentType === 'bank_transfer' && !deliveryDepositor.trim()) {
          alert('계좌이체를 선택하셨습니다. 입금자명을 입력해 주세요.');
          return;
        }

        const pickedProducts = fixedProducts
          .map(p => ({
            name: String(p.label || '상품'),
            qtyNum: Math.max(0, deliveryProductQuantities[p.id] || 0),
            unit: getEffectiveUnitLabel(p)
          }))
          .filter(p => p.qtyNum > 0);

        const configuredShippingFee = parseNumericPrice(rawDeliveryCfg?.shippingFee);
        const freeShippingMinAmount = parseNumericPrice(rawDeliveryCfg?.freeShippingMinAmount);
        const isFreeShipping =
          freeShippingMinAmount > 0 && fixedSummary.finalTotal >= freeShippingMinAmount;
        const appliedShippingFee = isFreeShipping ? 0 : configuredShippingFee;
        const grandTotal = fixedSummary.finalTotal + appliedShippingFee;

        const formattedProductList =
          pickedProducts.length === 1
            ? pickedProducts[0].name
            : pickedProducts.map(p => `${p.name} ${p.qtyNum}${p.unit}`).join(', ');
        const totalQtySummary =
          pickedProducts.length === 1
            ? `${pickedProducts[0].qtyNum}${pickedProducts[0].unit}`
            : `총 ${fixedSummary.totalQty}${pickedProducts[0].unit}`;
        const senderProductSummary =
          pickedProducts.length === 1
            ? `${pickedProducts[0].name} ${pickedProducts[0].qtyNum}${pickedProducts[0].unit}`
            : `${formattedProductList} (${totalQtySummary})`;

        let paymentAmountSummary = `${grandTotal.toLocaleString('ko-KR')}원`;
        if (configuredShippingFee > 0) {
          paymentAmountSummary = isFreeShipping
            ? `${grandTotal.toLocaleString('ko-KR')}원 (상품 ${fixedSummary.finalTotal.toLocaleString('ko-KR')}원 · 무료배송)`
            : `${grandTotal.toLocaleString('ko-KR')}원 (상품 ${fixedSummary.finalTotal.toLocaleString('ko-KR')}원 + 택배비 ${appliedShippingFee.toLocaleString('ko-KR')}원)`;
        } else if (fixedSummary.savedAmount > 0) {
          paymentAmountSummary = `${grandTotal.toLocaleString('ko-KR')}원 (묶음할인 적용)`;
        }

        dataObj['주문 상품 - 상품명'] = formattedProductList;
        dataObj['주문 상품 - 수량'] = totalQtySummary;
        dataObj['주문 상품 - 결제금액'] = paymentAmountSummary;
        dataObj['보내는 분 - 상품명'] = senderProductSummary;
        dataObj['주문 상품 - 결제확인'] =
          deliveryPaymentType === 'card_done'
            ? '매장 결제 완료 (카드/현금)'
            : `계좌이체 (입금자: ${deliveryDepositor.trim()})`;
        if (deliveryPaymentType === 'bank_transfer') {
          dataObj['주문 상품 - 입금자명'] = deliveryDepositor.trim();
        }
      } else {
        const validItems = deliveryItems
          .map(it => ({ name: it.name.trim(), qty: (it.qty || '1').trim() }))
          .filter(it => it.name !== '');

        if (validItems.length === 0) {
          alert('주문(발송)하실 상품명을 입력해 주세요.');
          return;
        }

        if (deliveryPaymentType === 'bank_transfer' && !deliveryDepositor.trim()) {
          alert('계좌이체를 선택하셨습니다. 입금자명을 입력해 주세요.');
          return;
        }

        const formattedProductList =
          validItems.length === 1
            ? validItems[0].name
            : validItems.map(it => `${it.name}(${it.qty})`).join(', ');
        const totalQtySummary =
          validItems.length === 1
            ? validItems[0].qty
            : validItems.map(it => `${it.qty}`).join(', ');

        // 기존 송장 엑셀 및 리스트 완벽 호환 + 상세 정보 저장
        dataObj['주문 상품 - 상품명'] = formattedProductList;
        dataObj['주문 상품 - 수량'] = totalQtySummary;
        dataObj['보내는 분 - 상품명'] =
          validItems.length === 1
            ? `${validItems[0].name} (${validItems[0].qty})`
            : formattedProductList;
        dataObj['주문 상품 - 결제확인'] =
          deliveryPaymentType === 'card_done'
            ? '매장 결제 완료 (카드/현금)'
            : `계좌이체 (입금자: ${deliveryDepositor.trim()})`;
        if (deliveryPaymentType === 'bank_transfer') {
          dataObj['주문 상품 - 입금자명'] = deliveryDepositor.trim();
        }
      }
    }

    if (
      id !== 'delivery-preset' &&
      id !== 'reservation-preset' &&
      id !== 'order-preset' &&
      id !== 'resume-preset'
    ) {
      const canonicalOrder = buildCanonicalFieldOrder(data?.fields || []);
      if (canonicalOrder.length > 0) {
        dataObj._fieldOrder = canonicalOrder;
      }
      if (data?.formTitle) {
        dataObj._formTitle = String(data.formTitle).trim();
      }
    }

    const newResponse = {
      store_id: targetStoreId,
      form_id: actualFormId || id,
      data: dataObj,
      status: '접수대기'
    };

    const buildOwnerOrderNotification = () => {
      if (!targetStoreId || targetStoreId === 'demo') return null;

      if (id === 'delivery-preset') {
        const sender = String(dataObj['보내는 분 - 이름'] || '고객').trim() || '고객';
        const prodSummary =
          String(dataObj['보내는 분 - 상품명'] || dataObj['주문 상품 - 상품명'] || '택배 상품').trim();
        const rawAmount = String(dataObj['주문 상품 - 결제금액'] || '').trim();
        const shortAmount = rawAmount ? rawAmount.split('(')[0].trim() : '';
        const payConfirm = String(dataObj['주문 상품 - 결제확인'] || '').includes('매장 결제')
          ? '매장결제'
          : '계좌이체';
        return {
          storeId: targetStoreId,
          title: `📦 [새 택배접수] ${sender}님`,
          message: shortAmount
            ? `${prodSummary} · ${shortAmount} (${payConfirm})`
            : `${prodSummary} (${payConfirm})`,
          url: '/?tab=delivery',
          adminTab: 'delivery',
        };
      }

      if (id === 'resume-preset') {
        const nameEntry = Object.entries(dataObj).find(
          ([k, v]) => !k.startsWith('_') && /이름|성함|지원자/.test(k) && typeof v === 'string' && v.trim()
        );
        const applicant = nameEntry ? String(nameEntry[1]).trim() : '지원자';
        return {
          storeId: targetStoreId,
          title: `📋 [새 이력서 접수] ${applicant}님`,
          message: '새로운 채용 지원서가 도착했습니다. 터치하여 확인하세요.',
          url: '/?tab=resume',
          adminTab: 'resume',
        };
      }

      const formTitleLabel = String(data?.formTitle || '간편폼').trim() || '간편폼';
      const customerEntry = Object.entries(dataObj).find(
        ([k, v]) =>
          !k.startsWith('_') &&
          /이름|성함|고객명|예약자|신청자|주문자|입금자/.test(k) &&
          typeof v === 'string' &&
          !String(v).startsWith('data:') &&
          String(v).trim() !== ''
      );
      const customerName = customerEntry ? String(customerEntry[1]).trim() : '고객';

      const targetTab =
        id === 'reservation-preset'
          ? 'reservation'
          : id === 'order-preset'
            ? 'order'
            : 'custom';

      const totalDepositStr = String(dataObj['총 입금 금액'] || '').trim();
      const dateEntry = Object.entries(dataObj).find(
        ([k, v]) =>
          !k.startsWith('_') &&
          /날짜|픽업일|예약일/.test(k) &&
          typeof v === 'string' &&
          String(v).trim() !== ''
      );
      const dateHint = dateEntry ? ` · ${String(dateEntry[1]).trim()}` : '';

      let detailBody = '새로운 접수가 도착했습니다. 터치하여 내역을 확인하세요.';
      if (totalDepositStr) {
        const pickedText =
          priceSummary.pickedLines && priceSummary.pickedLines.length > 0
            ? `${priceSummary.pickedLines.join(', ')} · `
            : '';
        const cleanTotal = totalDepositStr.split('(')[0].trim();
        detailBody = `${pickedText}${cleanTotal}${dateHint}`;
      } else if (formTitleLabel.includes('단골')) {
        detailBody = '새 단골 고객이 등록되었습니다! 터치하여 확인하세요.';
      } else if (dateHint) {
        detailBody = `새 신청이 접수되었습니다${dateHint}`;
      }

      return {
        storeId: targetStoreId,
        title: `🔔 [${formTitleLabel}] ${customerName}님 접수!`,
        message: detailBody,
        url: `/?tab=${targetTab}`,
        adminTab: targetTab,
      };
    };

    const submitData = async () => {
      const { error } = await supabase.from('ssakdaform_responses').insert([newResponse]);
      if (error) {
        console.error('Supabase Insert Error:', error);
        throw new Error(error.message);
      }

      // 사장님 전용 실시간 알림 발송 (실패하더라도 고객 접수 완료에는 전혀 영향 없음)
      const ownerAlertPayload = buildOwnerOrderNotification();
      if (ownerAlertPayload) {
        try {
          await fetch('/api/push/owner-order', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            keepalive: true,
            body: JSON.stringify(ownerAlertPayload),
          });
        } catch {}
      }
    };
    
    submitData().then(() => {
      alert(id === 'resume-preset'
        ? '이력서 지원이 성공적으로 접수되었습니다!\n확인 후 연락드리겠습니다.'
        : '신청이 완료되었습니다. 감사합니다!'
      );
      window.location.reload();
    }).catch(err => {
      console.error(err);
      alert('접수 중 오류가 발생했습니다.');
    });
  };

  const handleCopyAccount = async (account: string) => {
    try {
      await navigator.clipboard.writeText(account);
      setCopiedAccount(account);
      setTimeout(() => setCopiedAccount(null), 2000);
    } catch (err) {
      console.error('Failed to copy account', err);
    }
  };

  const isResumeForm = id === 'resume-preset';
  // 고객에게 보이는 모든 간편폼(대표 가입 화면, 사전예약 등 맞춤폼)에 새 디자인(뱃지 한 줄 + 얼은 계좌·조회 + 입력칸 위로)을 적용
  const isMainStoreForm = !isResumeForm && id !== 'delivery-preset';
  // 매장 대표 가입 화면(/store/매장ID)에서만 쓰는 '단골 등록' 제목 스타일 구분용
  const isStoreSignupForm = overrideFormCode === '__main__';
  const isCompactTop = isMainStoreForm || id === 'delivery-preset';

  return (
    <div className="min-h-screen bg-[#F9F9F8] flex flex-col items-center py-8 sm:py-12 px-2 sm:px-4 font-sans selection:bg-indigo-100 selection:text-indigo-900 relative">
      
      <div className="w-full max-w-md bg-white rounded-2xl shadow-[0_8px_30px_rgb(0,0,0,0.04)] overflow-hidden border border-stone-100">
        
        <div className={`bg-gradient-to-br ${isResumeForm ? 'from-emerald-700 to-teal-900' : 'from-[#3B0764] via-[#5B21B6] to-[#4C1D95]'} px-4 sm:px-6 py-6 sm:py-7 text-center relative overflow-hidden`}>
          <div className="absolute inset-0 bg-[radial-gradient(#fff_1px,transparent_1px)] [background-size:16px_16px] opacity-10"></div>
          <div className="relative z-10 flex flex-col items-center">
            <h2 className="text-[22px] sm:text-[26px] font-black text-white tracking-tight drop-shadow-md leading-snug">
              {storeInfo?.name || data.storeName}
            </h2>
          </div>
        </div>
        
        <div className={`px-3 sm:px-6 py-4 sm:py-7 ${isMainStoreForm ? 'flex flex-col' : ''}`}>
          {/* 폼 제목: 상호명과 분리해서 눈에 잘 띄게 크게 표시 */}
          <div className="order-first text-center mb-5 pt-1">
            <h1 className={`text-[22px] sm:text-[25px] font-black tracking-tight leading-snug break-keep ${isResumeForm ? 'text-emerald-900' : 'text-[#2E1065]'}`}>
              {data.formTitle}
            </h1>
            <div className={`mt-2.5 mx-auto w-10 h-[3px] rounded-full ${isResumeForm ? 'bg-emerald-500' : 'bg-[#7C3AED]'}`}></div>
            {String(data.eventPeriod || '').trim() && (
              <div className="mt-4 inline-flex flex-wrap items-center justify-center gap-x-2 gap-y-0.5 px-5 py-2 rounded-2xl bg-amber-50 border-2 border-amber-200 text-[14px] font-extrabold text-amber-900 shadow-[0_1px_4px_rgba(180,120,20,0.12)]">
                <span className="text-amber-700 text-[12.5px]">행사기간</span>
                <span className="font-black">{String(data.eventPeriod).trim()}</span>
              </div>
            )}
          </div>
          {storeInfo && (storeInfo.name || storeInfo.ownerName || storeInfo.address || storeInfo.phone || storeInfo.hours || storeInfo.closedDays || storeInfo.extraNotice) && (
            <div className="mb-6">
              <button 
                type="button"
                onClick={() => setIsStoreInfoOpen(!isStoreInfoOpen)}
                className="flex items-center gap-2 text-[13px] font-extrabold text-purple-950 hover:text-purple-900 transition-all mx-auto bg-purple-50/80 hover:bg-purple-100/80 border-2 border-purple-200 hover:border-purple-300 shadow-xs px-4 py-2 rounded-full active:scale-95"
              >
                <Store className="w-4 h-4 text-purple-700" />
                <span>가게 정보 보기</span>
                {isStoreInfoOpen ? <ChevronUp className="w-4 h-4 text-purple-700" /> : <ChevronDown className="w-4 h-4 text-purple-700" />}
              </button>
              
              {isStoreInfoOpen && (
                <div className="mt-3 p-4 bg-purple-50/40 border border-purple-100 rounded-2xl text-[13.5px] text-gray-800 space-y-2.5 animate-in fade-in slide-in-from-top-2 duration-200">
                  {storeInfo.name && (
                    <div className="flex items-start gap-2.5">
                      <Store className="w-4 h-4 text-purple-700 shrink-0 mt-0.5" />
                      <div><span className="font-extrabold text-purple-950 mr-2">상호명:</span><span className="font-semibold text-gray-900">{storeInfo.name}</span></div>
                    </div>
                  )}

                  {storeInfo.ownerName && (
                    <div className="flex items-start gap-2.5">
                      <User className="w-4 h-4 text-purple-700 shrink-0 mt-0.5" />
                      <div><span className="font-extrabold text-purple-950 mr-2">대표자:</span><span className="font-semibold text-gray-900">{storeInfo.ownerName}</span></div>
                    </div>
                  )}
                  {storeInfo.address && (
                    <div className="flex items-start gap-2.5">
                      <MapPin className="w-4 h-4 text-purple-700 shrink-0 mt-0.5" />
                      <div><span className="font-extrabold text-purple-950 mr-2">주소:</span><span className="font-semibold text-gray-900">{storeInfo.address}</span></div>
                    </div>
                  )}
                  {storeInfo.phone && (
                    <div className="flex items-start gap-2.5">
                      <Phone className="w-4 h-4 text-purple-700 shrink-0 mt-0.5" />
                      <div><span className="font-extrabold text-purple-950 mr-2">전화번호:</span><span className="font-bold text-purple-800">{storeInfo.phone}</span></div>
                    </div>
                  )}
                  {storeInfo.hours && (
                    <div className="flex items-start gap-2.5">
                      <Clock className="w-4 h-4 text-purple-700 shrink-0 mt-0.5" />
                      <div><span className="font-extrabold text-purple-950 mr-2">영업시간:</span><span className="font-semibold text-gray-900">{storeInfo.hours}</span></div>
                    </div>
                  )}
                  {storeInfo.closedDays && (
                    <div className="flex items-start gap-2.5">
                      <CalendarX className="w-4 h-4 text-purple-700 shrink-0 mt-0.5" />
                      <div><span className="font-extrabold text-purple-950 mr-2">휴무일:</span><span className="font-semibold text-gray-900">{storeInfo.closedDays}</span></div>
                    </div>
                  )}
                  {storeInfo.extraNotice && (
                    <div className="flex items-start gap-2.5">
                      <Info className="w-4 h-4 text-purple-700 shrink-0 mt-0.5" />
                      <div><span className="font-extrabold text-purple-950 mr-2">기타 안내:</span><span className="font-semibold text-gray-900 whitespace-pre-line">{storeInfo.extraNotice}</span></div>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* 결제 및 계좌 안내: 접이식 (이름·계좌번호는 누를 때만 표시) */}
          {!isResumeForm && (
            <AccountInfoCard
              accounts={accounts}
              paymentLink={storeInfo?.paymentLink}
              className={isMainStoreForm ? 'order-[5] mb-2' : 'mb-3'}
            />
          )}

          {/* 세일 · 블로그 · 당근마켓 · 택배접수 뱃지 버튼을 한 줄에 나란히 (모든 간편폼 공통) */}
          {isMainStoreForm && (
            <StoreBadgeRow
              storeId={targetStoreId}
              storeName={storeInfo?.name || data?.storeName || '우리 매장'}
              shopLinks={storeInfo?.shopLinks}
              showDelivery={storeInfo?.showDeliveryButton !== false}
              className="order-[4] mb-4"
            />
          )}

          {/* 🛍️ 택배접수 화면에서도 상단 뱃지·행사 배너를 동일하게 깔끔히 표시 */}
          {!isResumeForm && !isMainStoreForm && id === 'delivery-preset' && (
            <StoreBadgeRow
              storeId={targetStoreId}
              storeName={storeInfo?.name || data?.storeName || '우리 매장'}
              shopLinks={storeInfo?.shopLinks}
              showDelivery={false}
              className="mb-3"
            />
          )}

          {/* 📦 기본 제공 [간편 택배 접수] & [직원채용 이력서] 바로가기 버튼 (설정에서 표시/숨김 선택 가능) */}
          {!isResumeForm &&
            id !== 'delivery-preset' &&
            (isMainStoreForm
              ? storeInfo?.showResumeButton !== false
              : storeInfo?.showDeliveryButton !== false || storeInfo?.showResumeButton !== false) && (
              <div
                className={`grid ${
                  !isMainStoreForm &&
                  storeInfo?.showDeliveryButton !== false &&
                  storeInfo?.showResumeButton !== false
                    ? 'grid-cols-2'
                    : 'grid-cols-1'
                } gap-2 mb-3 ${isMainStoreForm ? 'order-[30]' : ''}`}
              >
                {!isMainStoreForm && storeInfo?.showDeliveryButton !== false && (
                  <a
                    href={`/form/delivery-preset?store=${encodeURIComponent(targetStoreId)}`}
                    className="px-3.5 py-2.5 rounded-xl bg-indigo-50/80 hover:bg-indigo-100/80 border border-indigo-200 hover:border-indigo-400 shadow-2xs transition-all flex items-center justify-between gap-1.5 group active:scale-[0.99]"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="text-[13px] sm:text-[13.5px] font-black text-indigo-950 tracking-tight leading-snug break-keep">
                        간편 택배 접수
                      </p>
                      <p className="text-[11px] font-semibold text-indigo-700/80 leading-snug mt-0.5 break-keep">
                        택배 발송 신청서 작성
                      </p>
                    </div>
                    <ChevronRight className="w-4 h-4 text-indigo-600 group-hover:translate-x-0.5 transition-transform shrink-0" />
                  </a>
                )}

                {storeInfo?.showResumeButton !== false && (
                  <a
                    href={`/form/resume-preset?store=${encodeURIComponent(targetStoreId)}`}
                    className="px-3.5 py-2.5 rounded-xl bg-emerald-50/70 hover:bg-emerald-100/70 border border-emerald-200 hover:border-emerald-400 shadow-2xs transition-all flex items-center justify-between gap-1.5 group active:scale-[0.99]"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="text-[13px] sm:text-[13.5px] font-black text-emerald-950 tracking-tight leading-snug break-keep">
                        직원채용 이력서
                      </p>
                      <p className="text-[11px] font-semibold text-emerald-700/80 leading-snug mt-0.5 break-keep">
                        매장 근무 간편 지원
                      </p>
                    </div>
                    <ChevronRight className="w-4 h-4 text-emerald-600 group-hover:translate-x-0.5 transition-transform shrink-0" />
                  </a>
                )}
              </div>
            )}

          {/* 🔍 내 접수 / 배송 조회 버튼 및 조회 모달 (이력서 폼 제외) */}
          {!isResumeForm && (
            <CustomerLookupSection
              storeId={targetStoreId}
              storeName={storeInfo?.name || data?.storeName || '우리 매장'}
              className={isMainStoreForm ? 'mb-4 order-[6]' : isCompactTop ? 'mb-4' : 'mb-6'}
              compact={isCompactTop}
            />
          )}

          {data.formDescription && (
            <div className={`mb-6 bg-amber-50/90 border border-amber-200 rounded-2xl px-4 sm:px-5 py-4 shadow-sm ${isMainStoreForm ? 'order-[7]' : ''}`}>
              <h3 className="font-extrabold text-amber-950 text-[14px] mb-2.5 pb-2 border-b border-amber-200/60 flex items-center gap-1.5">
                <span className="w-1.5 h-1.5 rounded-full bg-amber-500"></span>
                사장님의 한마디
              </h3>
              <SmartOwnerMessage text={data.formDescription} />
            </div>
          )}

          <form className={`space-y-7 ${isMainStoreForm ? 'order-[10] mb-6' : ''}`} onSubmit={handleSubmit}>
            {(() => {
              const senderFields = data.fields.filter((f: any) => f.label.includes('보내는 분'));
              const receiverFields = data.fields.filter((f: any) => f.label.includes('받는 분'));
              const otherFields = data.fields.filter((f: any) => !f.label.includes('보내는 분') && !f.label.includes('받는 분'));
              const priceSummary = calculatePricedFieldsSummary(data.fields, itemQuantities);
              const lastPricedOtherField = [...otherFields]
                .reverse()
                .find((f: any) => parseNumericPrice(f.unitPrice) > 0);

              const renderField = (field: any, groupType: 'sender' | 'receiver' | 'other') => {
                let labelClass = "block text-[13px] font-bold mb-1.5 ";
                let inputClass = "w-full px-3.5 py-2.5 text-[14px] rounded-xl border bg-white focus:outline-none transition-all duration-200 text-gray-900 placeholder-gray-400 ";

                if (groupType === 'sender') {
                  labelClass += "text-slate-800";
                  inputClass += "border-slate-300 focus:border-slate-600 focus:ring-1 focus:ring-slate-600 shadow-sm";
                } else if (groupType === 'receiver') {
                  labelClass += "text-[#5C4D3C]";
                  inputClass += "border-[#D4C4B1] focus:border-[#8B7355] focus:ring-1 focus:ring-[#8B7355] shadow-sm";
                } else {
                  labelClass += "text-gray-800";
                  inputClass += "border-gray-300 focus:border-gray-500 focus:ring-1 focus:ring-gray-500 shadow-sm";
                }

                const displayLabel = field.label ? field.label.replace('보내는 분 - ', '').replace('받는 분 - ', '') : '제목 없는 항목';
                const isPricedField = parseNumericPrice(field.unitPrice) > 0;

                return (
                  <div key={field.id} className="relative mb-3.5 last:mb-0">
                    <label className={labelClass}>
                      {displayLabel}
                      {isPricedField ? null : field.required ? (
                        <span className="text-red-500 ml-1">*</span>
                      ) : (
                        <span className="text-gray-400 text-[11.5px] font-medium ml-1">(선택)</span>
                      )}
                    </label>
                    
                    {isPricedField ? (
                      <PricedQuantityControl
                        field={field}
                        qty={itemQuantities[field.id] || 0}
                        isBulkApplied={priceSummary.isBulkApplied}
                        onChangeQty={nextQty =>
                          setItemQuantities(prev => ({ ...prev, [field.id]: nextQty }))
                        }
                      />
                    ) : field.type === 'photo' ? (
                      <div className="bg-white border border-gray-300 rounded-xl p-3.5 shadow-sm">
                        {fileValues[field.label] ? (
                          <div className="flex items-center gap-4">
                            <img 
                              src={fileValues[field.label]} 
                              alt="첨부 사진 미리보기" 
                              className="w-20 h-24 object-cover rounded-lg border border-gray-200 shadow-xs shrink-0"
                            />
                            <div className="flex-1 min-w-0">
                              <p className="text-[13px] font-bold text-emerald-700 flex items-center gap-1">
                                <FileCheck className="w-4 h-4 shrink-0" />
                                사진이 등록되었습니다
                              </p>
                              <p className="text-[12px] text-gray-500 truncate mt-0.5">{fileNames[field.label]}</p>
                              <button
                                type="button"
                                onClick={() => clearFile(field.label)}
                                className="mt-2 inline-flex items-center gap-1 px-2.5 py-1 bg-red-50 text-red-600 hover:bg-red-100 rounded-md text-[12px] font-bold transition-colors"
                              >
                                <X className="w-3.5 h-3.5" /> 다시 선택
                              </button>
                            </div>
                          </div>
                        ) : (
                          <label className="flex flex-col items-center justify-center py-4 px-3 border-2 border-dashed border-gray-200 hover:border-emerald-400 rounded-xl cursor-pointer bg-gray-50/50 hover:bg-emerald-50/30 transition-all">
                            <Camera className="w-7 h-7 text-emerald-600 mb-1.5" />
                            <span className="text-[13px] font-bold text-gray-700">클릭하여 사진 촬영 또는 앨범에서 선택</span>
                            <span className="text-[11.5px] text-gray-400 mt-0.5">{field.placeholder}</span>
                            <input
                              type="file"
                              accept="image/*"
                              onChange={(e) => handleFileUpload(field.label, e)}
                              className="hidden"
                            />
                          </label>
                        )}
                      </div>
                    ) : field.type === 'file' ? (
                      <div className="bg-white border border-gray-300 rounded-xl p-3.5 shadow-sm">
                        {fileValues[field.label] ? (
                          <div className="flex items-center justify-between gap-3">
                            <div className="flex items-center gap-3 min-w-0">
                              {fileValues[field.label].startsWith('data:image/') ? (
                                <img 
                                  src={fileValues[field.label]} 
                                  alt="증빙서류 미리보기" 
                                  className="w-14 h-14 object-cover rounded-lg border border-gray-200 shrink-0"
                                />
                              ) : (
                                <div className="w-12 h-12 rounded-lg bg-emerald-50 flex items-center justify-center shrink-0">
                                  <FileCheck className="w-6 h-6 text-emerald-600" />
                                </div>
                              )}
                              <div className="min-w-0">
                                <p className="text-[13px] font-bold text-emerald-700">서류 첨부 완료</p>
                                <p className="text-[12px] text-gray-500 truncate mt-0.5">{fileNames[field.label]}</p>
                              </div>
                            </div>
                            <button
                              type="button"
                              onClick={() => clearFile(field.label)}
                              className="px-2.5 py-1.5 bg-red-50 text-red-600 hover:bg-red-100 rounded-lg text-[12px] font-bold shrink-0 transition-colors"
                            >
                              삭제
                            </button>
                          </div>
                        ) : (
                          <label className="flex items-center justify-center gap-2.5 py-3.5 px-3 border-2 border-dashed border-gray-200 hover:border-emerald-400 rounded-xl cursor-pointer bg-gray-50/50 hover:bg-emerald-50/30 transition-all">
                            <Paperclip className="w-5 h-5 text-emerald-600 shrink-0" />
                            <div className="text-left">
                              <p className="text-[13px] font-bold text-gray-700">증빙서류 (보건증 등) 사진/파일 첨부하기</p>
                              <p className="text-[11.5px] text-gray-400">{field.placeholder}</p>
                            </div>
                            <input
                              type="file"
                              accept="image/*,.pdf"
                              onChange={(e) => handleFileUpload(field.label, e)}
                              className="hidden"
                            />
                          </label>
                        )}
                      </div>
                    ) : field.type === 'textarea' ? (
                      <textarea 
                        name={field.label}
                        className={inputClass}
                        placeholder={field.placeholder || getSmartPlaceholder(field.label)}
                        required={field.required}
                        rows={3}
                      />
                    ) : field.type === 'checkbox' ? (
                      <label className={`flex items-start gap-2.5 p-3 rounded-xl border cursor-pointer transition-colors bg-white shadow-sm ${groupType === 'sender' ? 'border-slate-300 hover:bg-slate-50' : groupType === 'receiver' ? 'border-[#D4C4B1] hover:bg-[#FDFBF7]' : 'border-gray-300 hover:bg-gray-50'}`}>
                        <input name={field.label} type="checkbox" className={`w-4 h-4 mt-0.5 rounded cursor-pointer ${groupType === 'sender' ? 'text-slate-600 border-slate-400 focus:ring-slate-600' : groupType === 'receiver' ? 'text-[#8B7355] border-[#D4C4B1] focus:ring-[#8B7355]' : 'text-gray-600 border-gray-400 focus:ring-gray-600'}`} />
                        <span className={`text-sm leading-relaxed ${groupType === 'sender' ? 'text-slate-800' : groupType === 'receiver' ? 'text-[#5C4D3C]' : 'text-gray-800'}`}>{field.placeholder || '동의합니다.'}</span>
                      </label>
                    ) : field.type === 'address' || /주소|배송지/.test(field.label || '') ? (
                      <div className="space-y-2">
                        <input 
                          type="text" 
                          name={field.label}
                          readOnly
                          required={field.required}
                          onClick={() => openPostcode(field.id)}
                          value={addressValues[field.id] || ''}
                          className={`${inputClass} cursor-pointer`}
                          placeholder={field.placeholder || "클릭하여 주소 검색"}
                        />
                        {addressValues[field.id] && (
                          <input 
                            type="text" 
                            name={`${field.label} - 상세주소`}
                            className={inputClass}
                            placeholder="상세 주소를 입력하세요"
                          />
                        )}
                      </div>
                    ) : field.type === 'time' ? (
                      <div className="flex gap-1.5 sm:gap-2">
                          <input 
                            type="hidden" 
                            name={field.label} 
                            value={`${timeValues[field.id]?.ampm || '오후'} ${timeValues[field.id]?.hour || '12'}:${timeValues[field.id]?.minute || '00'}`} 
                          />
                          <select
                            className={inputClass + " !px-1 sm:!px-2 text-center !pr-6"}
                            style={{ backgroundImage: 'url("data:image/svg+xml;charset=UTF-8,%3csvg xmlns=\'http://www.w3.org/2000/svg\' viewBox=\'0 0 24 24\' fill=\'none\' stroke=\'currentColor\' stroke-width=\'2\' stroke-linecap=\'round\' stroke-linejoin=\'round\'%3e%3cpolyline points=\'6 9 12 15 18 9\'%3e%3c/polyline%3e%3c/svg%3e")', backgroundRepeat: 'no-repeat', backgroundPosition: 'right 0.5rem center', backgroundSize: '1em 1em', appearance: 'none' }}
                            value={timeValues[field.id]?.ampm || '오후'}
                            onChange={(e) => handleTimeChange(field.id, 'ampm', e.target.value)}
                          >
                            <option value="오전">오전</option>
                            <option value="오후">오후</option>
                          </select>
                          <select
                            className={inputClass + " !px-1 sm:!px-2 text-center !pr-6"}
                            style={{ backgroundImage: 'url("data:image/svg+xml;charset=UTF-8,%3csvg xmlns=\'http://www.w3.org/2000/svg\' viewBox=\'0 0 24 24\' fill=\'none\' stroke=\'currentColor\' stroke-width=\'2\' stroke-linecap=\'round\' stroke-linejoin=\'round\'%3e%3cpolyline points=\'6 9 12 15 18 9\'%3e%3c/polyline%3e%3c/svg%3e")', backgroundRepeat: 'no-repeat', backgroundPosition: 'right 0.5rem center', backgroundSize: '1em 1em', appearance: 'none' }}
                            value={timeValues[field.id]?.hour || '12'}
                            onChange={(e) => handleTimeChange(field.id, 'hour', e.target.value)}
                          >
                            {Array.from({ length: 12 }, (_, i) => i + 1).map(h => (
                              <option key={h} value={h.toString().padStart(2, '0')}>{h.toString().padStart(2, '0')}</option>
                            ))}
                          </select>
                          <select
                            className={inputClass + " !px-1 sm:!px-2 text-center !pr-6"}
                            style={{ backgroundImage: 'url("data:image/svg+xml;charset=UTF-8,%3csvg xmlns=\'http://www.w3.org/2000/svg\' viewBox=\'0 0 24 24\' fill=\'none\' stroke=\'currentColor\' stroke-width=\'2\' stroke-linecap=\'round\' stroke-linejoin=\'round\'%3e%3cpolyline points=\'6 9 12 15 18 9\'%3e%3c/polyline%3e%3c/svg%3e")', backgroundRepeat: 'no-repeat', backgroundPosition: 'right 0.5rem center', backgroundSize: '1em 1em', appearance: 'none' }}
                            value={timeValues[field.id]?.minute || '00'}
                            onChange={(e) => handleTimeChange(field.id, 'minute', e.target.value)}
                          >
                            {['00', '10', '20', '30', '40', '50'].map(m => (
                              <option key={m} value={m}>{m}</option>
                            ))}
                          </select>
                        </div>
                    ) : (
                      <input 
                        name={field.label}
                        type={field.type === 'phone' ? 'tel' : field.type} 
                        className={inputClass}
                        placeholder={field.placeholder || getSmartPlaceholder(field.label)}
                        defaultValue={field.defaultValue}
                        required={field.required}
                      />
                    )}
                  </div>
                );
              };

              const rawDeliveryCfg = storeInfo?.deliveryConfig;
              const configuredDeliveryProducts: (PricedFieldLike & { subLabel?: string })[] =
                id === 'delivery-preset' &&
                rawDeliveryCfg?.enabled &&
                Array.isArray(rawDeliveryCfg?.products)
                  ? rawDeliveryCfg.products
                      .filter(
                        (p: any) =>
                          String(p?.label || '').trim() !== '' &&
                          parseNumericPrice(p?.unitPrice) > 0
                      )
                      .map((p: any, idx: number) => ({
                        id: Number(p.id) || idx + 1,
                        label: String(p.label).trim(),
                        subLabel: String(p.subLabel || p.placeholder || '').trim(),
                        unitLabel: String(p.unitLabel || '팩').trim() || '팩',
                        unitPrice: parseNumericPrice(p.unitPrice),
                        twoPackPrice: parseNumericPrice(p.twoPackPrice)
                      }))
                  : [];
              const useFixedDeliveryProducts =
                id === 'delivery-preset' && configuredDeliveryProducts.length > 0;
              const deliveryItemsSummary = calculatePricedFieldsSummary(
                configuredDeliveryProducts,
                deliveryProductQuantities
              );
              const configuredShippingFee = parseNumericPrice(rawDeliveryCfg?.shippingFee);
              const freeShippingMinAmount = parseNumericPrice(
                rawDeliveryCfg?.freeShippingMinAmount
              );
              const isDeliveryFreeShipping =
                deliveryItemsSummary.totalQty > 0 &&
                freeShippingMinAmount > 0 &&
                deliveryItemsSummary.finalTotal >= freeShippingMinAmount;
              const appliedDeliveryShippingFee =
                deliveryItemsSummary.totalQty > 0
                  ? isDeliveryFreeShipping
                    ? 0
                    : configuredShippingFee
                  : 0;
              const deliveryGrandTotal =
                deliveryItemsSummary.finalTotal + appliedDeliveryShippingFee;
              const hasDeliveryBulkRule = configuredDeliveryProducts.some(
                p => parseNumericPrice(p.twoPackPrice) > 0
              );

              return (
                <div className="space-y-5">
                  {/* 간편 택배 접수 전용: 보내는 분 위쪽 [주문 상품 및 결제 확인] 섹션 */}
                  {id === 'delivery-preset' && (
                    <div className="bg-purple-50/70 border border-purple-200 rounded-2xl p-3.5 sm:p-5 shadow-sm space-y-4">
                      <div className="flex items-center justify-between">
                        <h3 className="font-extrabold text-[#3B0764] text-base flex items-center gap-2">
                          <span className="w-2 h-6 bg-[#5B21B6] rounded-full inline-block"></span>
                          주문 상품 및 결제 확인
                        </h3>
                        {!useFixedDeliveryProducts && deliveryItems.length < 5 && (
                          <button
                            type="button"
                            onClick={handleAddDeliveryItem}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white border border-purple-200 hover:bg-purple-100 text-[#5B21B6] text-xs font-extrabold transition-colors shadow-2xs"
                          >
                            <Plus className="w-3.5 h-3.5" />
                            <span>상품 추가</span>
                          </button>
                        )}
                      </div>

                      {/* 1. 고정 상품 수량 선택 + 자동 금액 계산 vs 일반 상품명 자유입력 */}
                      {useFixedDeliveryProducts ? (
                        <div className="space-y-3">
                          {configuredDeliveryProducts.map(prod => (
                            <div key={prod.id}>
                              <label className="block text-[13.5px] font-extrabold text-[#3B0764] mb-1.5 flex items-center gap-1.5">
                                <span>{prod.label}</span>
                                {prod.subLabel && (
                                  <span className="text-[12px] font-bold text-[#6D28D9]">
                                    ({prod.subLabel})
                                  </span>
                                )}
                              </label>
                              <PricedQuantityControl
                                field={prod}
                                qty={deliveryProductQuantities[prod.id] || 0}
                                isBulkApplied={deliveryItemsSummary.isBulkApplied}
                                includeHiddenInput={false}
                                onChangeQty={nextQty =>
                                  setDeliveryProductQuantities(prev => ({
                                    ...prev,
                                    [prod.id]: nextQty
                                  }))
                                }
                              />
                            </div>
                          ))}

                          {/* 택배 주문 금액 자동계산 박스 */}
                          <div className="rounded-2xl border-2 border-[#C4B5FD] bg-gradient-to-r from-[#FAF7FF] via-[#F6F0FF] to-[#EFE7FF] p-4 shadow-xs">
                            {deliveryItemsSummary.totalQty === 0 ? (
                              <div className="text-center py-0.5">
                                <p className="text-[13px] font-extrabold text-[#4C1D95]">
                                  수량을 선택하시면 결제(입금)하실 금액이 자동 계산됩니다
                                </p>
                                {hasDeliveryBulkRule && (
                                  <p className="text-[11.5px] font-semibold text-[#6D28D9]/85 mt-0.5">
                                    종류 상관없이 합계 2{getEffectiveUnitLabel(configuredDeliveryProducts[0])} 이상 선택 시 묶음 할인가가 자동 적용됩니다.
                                  </p>
                                )}
                                {configuredShippingFee > 0 && (
                                  <p className="text-[11.5px] font-bold text-purple-800/80 mt-0.5">
                                    택배비 {configuredShippingFee.toLocaleString('ko-KR')}원
                                    {freeShippingMinAmount > 0
                                      ? ` (상품 ${freeShippingMinAmount.toLocaleString('ko-KR')}원 이상 무료배송)`
                                      : ' 포함 자동 합산'}
                                  </p>
                                )}
                              </div>
                            ) : (
                              <div className="space-y-2.5">
                                <div className="flex items-center justify-between gap-2 flex-wrap">
                                  <span className="text-[12px] font-bold text-[#4C1D95] break-keep">
                                    {deliveryItemsSummary.pickedLines.join(' + ')} (총{' '}
                                    {deliveryItemsSummary.totalQty}
                                    {getEffectiveUnitLabel(configuredDeliveryProducts[0])})
                                  </span>
                                  {deliveryItemsSummary.savedAmount > 0 && (
                                    <span className="px-2 py-0.5 rounded-full bg-rose-100 border border-rose-200 text-rose-700 text-[11px] font-extrabold">
                                      -{deliveryItemsSummary.savedAmount.toLocaleString('ko-KR')}원 할인 적용
                                    </span>
                                  )}
                                </div>

                                {configuredShippingFee > 0 && (
                                  <div className="pt-1.5 border-t border-purple-200/70 space-y-1 text-[12.5px]">
                                    <div className="flex items-center justify-between text-gray-700">
                                      <span className="font-bold">상품 금액</span>
                                      <span className="font-extrabold text-gray-900">
                                        {deliveryItemsSummary.savedAmount > 0 && (
                                          <span className="text-[11.5px] text-gray-400 line-through mr-1.5 font-semibold">
                                            {deliveryItemsSummary.originalTotal.toLocaleString('ko-KR')}원
                                          </span>
                                        )}
                                        {deliveryItemsSummary.finalTotal.toLocaleString('ko-KR')}원
                                      </span>
                                    </div>
                                    <div className="flex items-center justify-between text-gray-700">
                                      <span className="font-bold">택배비</span>
                                      {isDeliveryFreeShipping ? (
                                        <span className="font-extrabold text-emerald-700">
                                          <span className="text-[11.5px] text-gray-400 line-through mr-1.5 font-semibold">
                                            {configuredShippingFee.toLocaleString('ko-KR')}원
                                          </span>
                                          무료배송
                                        </span>
                                      ) : (
                                        <span className="font-extrabold text-gray-900">
                                          +{appliedDeliveryShippingFee.toLocaleString('ko-KR')}원
                                        </span>
                                      )}
                                    </div>
                                    {!isDeliveryFreeShipping &&
                                      freeShippingMinAmount > 0 &&
                                      freeShippingMinAmount > deliveryItemsSummary.finalTotal && (
                                        <p className="text-[11px] font-bold text-[#6D28D9] text-right">
                                          상품{' '}
                                          {(
                                            freeShippingMinAmount - deliveryItemsSummary.finalTotal
                                          ).toLocaleString('ko-KR')}
                                          원 더 담으시면 무료배송!
                                        </p>
                                      )}
                                  </div>
                                )}

                                <div className="flex items-baseline justify-between gap-2 pt-1.5 border-t border-purple-200/80">
                                  <span className="text-[14px] font-extrabold text-gray-900">
                                    {deliveryPaymentType === 'bank_transfer'
                                      ? '총 입금하실 금액'
                                      : '총 결제 금액'}
                                  </span>
                                  <div className="text-right">
                                    {configuredShippingFee === 0 &&
                                      deliveryItemsSummary.savedAmount > 0 && (
                                        <span className="text-[12px] font-bold text-gray-400 line-through mr-2">
                                          {deliveryItemsSummary.originalTotal.toLocaleString('ko-KR')}원
                                        </span>
                                      )}
                                    <span className="text-[21px] sm:text-[23px] font-black text-[#4C1D95] tracking-tight">
                                      {deliveryGrandTotal.toLocaleString('ko-KR')}원
                                    </span>
                                  </div>
                                </div>

                                {/* 계좌이체 선택 & 수량 1개 이상 선택 시 바로 복사 가능한 계좌 안내 */}
                                {deliveryPaymentType === 'bank_transfer' &&
                                  Array.isArray(accounts) &&
                                  accounts.length > 0 && (
                                    <div className="pt-2 border-t border-purple-200/70 space-y-1.5">
                                      {accounts.map((acc, idx) => (
                                        <div
                                          key={idx}
                                          className="flex items-center justify-between gap-2 bg-white/95 border border-purple-200/80 rounded-xl px-3 py-2"
                                        >
                                          <div className="min-w-0 flex items-center gap-1.5 flex-wrap text-[12px]">
                                            <span className="font-extrabold text-[#5B21B6]">
                                              {acc.bank}
                                            </span>
                                            <span className="font-mono font-bold text-gray-900 text-[13.5px]">
                                              {acc.accountNumber}
                                            </span>
                                            <span className="text-gray-500 font-medium">
                                              ({acc.holder})
                                            </span>
                                          </div>
                                          <button
                                            type="button"
                                            onClick={() => handleCopyAccount(acc.accountNumber)}
                                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#5B21B6] hover:bg-[#4C1D95] text-white text-[11.5px] font-extrabold shrink-0 transition-colors active:scale-95"
                                          >
                                            {copiedAccount === acc.accountNumber ? (
                                              <>
                                                <CheckCircle2 className="w-3.5 h-3.5 text-amber-300" />
                                                <span>복사됨</span>
                                              </>
                                            ) : (
                                              <>
                                                <Copy className="w-3.5 h-3.5" />
                                                <span>계좌복사</span>
                                              </>
                                            )}
                                          </button>
                                        </div>
                                      ))}
                                    </div>
                                  )}
                              </div>
                            )}
                          </div>
                        </div>
                      ) : (
                        <div className="space-y-2.5">
                          {deliveryItems.map((item, idx) => (
                            <div key={idx} className="flex items-end gap-2">
                              <div className="flex-1 min-w-0">
                                {idx === 0 && (
                                  <label className="block text-[13px] font-bold text-[#3B0764] mb-1.5">
                                    상품명 <span className="text-red-500">*</span>
                                  </label>
                                )}
                                <input
                                  type="text"
                                  required={idx === 0}
                                  value={item.name}
                                  onChange={e => handleDeliveryItemChange(idx, 'name', e.target.value)}
                                  placeholder="예: 한우 선물세트 1호"
                                  className="w-full px-3.5 py-2.5 text-[14px] rounded-xl border border-purple-200 bg-white focus:outline-none focus:border-[#5B21B6] focus:ring-1 focus:ring-[#5B21B6] text-gray-900 placeholder-gray-400 shadow-xs"
                                />
                              </div>

                              <div className="w-24 sm:w-28 shrink-0">
                                {idx === 0 && (
                                  <label className="block text-[13px] font-bold text-[#3B0764] mb-1.5">
                                    수량 <span className="text-red-500">*</span>
                                  </label>
                                )}
                                <input
                                  type="text"
                                  required={idx === 0}
                                  value={item.qty}
                                  onChange={e => handleDeliveryItemChange(idx, 'qty', e.target.value)}
                                  placeholder="예: 1개"
                                  className="w-full px-3 py-2.5 text-[14px] rounded-xl border border-purple-200 bg-white focus:outline-none focus:border-[#5B21B6] focus:ring-1 focus:ring-[#5B21B6] text-gray-900 text-center font-bold placeholder-gray-400 shadow-xs"
                                />
                              </div>

                              {deliveryItems.length > 1 && (
                                <button
                                  type="button"
                                  onClick={() => handleRemoveDeliveryItem(idx)}
                                  className="p-2.5 mb-0.5 rounded-xl bg-white border border-gray-200 text-gray-400 hover:text-red-600 hover:border-red-200 transition-colors shrink-0"
                                  title="상품 삭제"
                                >
                                  <Trash2 className="w-4 h-4" />
                                </button>
                              )}
                            </div>
                          ))}
                        </div>
                      )}

                      {/* 2. 결제 방식 선택 (매장 결제 완료 vs 계좌이체/입금자명) */}
                      <div className="pt-2 border-t border-purple-200/70">
                        <label className="block text-[13px] font-bold text-[#3B0764] mb-2">
                          결제 확인 <span className="text-red-500">*</span>
                        </label>
                        <div className="grid grid-cols-2 gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              deliveryPaymentTouchedRef.current = true;
                              setDeliveryPaymentType('bank_transfer');
                            }}
                            className={`py-3 px-3 rounded-xl border-2 text-left transition-all flex flex-col justify-center ${
                              deliveryPaymentType === 'bank_transfer'
                                ? 'bg-[#5B21B6] border-[#5B21B6] text-white shadow-sm'
                                : 'bg-white border-purple-200 text-gray-700 hover:bg-purple-50/50'
                            }`}
                          >
                            <div className="flex items-center justify-between">
                              <span className="text-[13px] sm:text-[13.5px] font-black break-keep">
                                🏦 계좌이체 (입금)
                              </span>
                              {deliveryPaymentType === 'bank_transfer' && (
                                <CheckCircle2 className="w-4 h-4 text-amber-300 shrink-0" />
                              )}
                            </div>
                            <span
                              className={`text-[11px] mt-0.5 font-semibold break-keep ${
                                deliveryPaymentType === 'bank_transfer' ? 'text-purple-100' : 'text-gray-400'
                              }`}
                            >
                              입금자명 입력
                            </span>
                          </button>

                          <button
                            type="button"
                            onClick={() => {
                              deliveryPaymentTouchedRef.current = true;
                              setDeliveryPaymentType('card_done');
                            }}
                            className={`py-3 px-3 rounded-xl border-2 text-left transition-all flex flex-col justify-center ${
                              deliveryPaymentType === 'card_done'
                                ? 'bg-[#5B21B6] border-[#5B21B6] text-white shadow-sm'
                                : 'bg-white border-purple-200 text-gray-700 hover:bg-purple-50/50'
                            }`}
                          >
                            <div className="flex items-center justify-between">
                              <span className="text-[13px] sm:text-[13.5px] font-black break-keep">
                                💳 매장 결제 완료
                              </span>
                              {deliveryPaymentType === 'card_done' && (
                                <CheckCircle2 className="w-4 h-4 text-amber-300 shrink-0" />
                              )}
                            </div>
                            <span
                              className={`text-[11px] mt-0.5 font-semibold break-keep ${
                                deliveryPaymentType === 'card_done' ? 'text-purple-100' : 'text-gray-400'
                              }`}
                            >
                              카드·현금 결제 완료 고객
                            </span>
                          </button>
                        </div>

                        {deliveryPaymentType === 'bank_transfer' ? (
                          <div className="mt-3 p-3.5 rounded-xl bg-white border border-purple-200 space-y-2.5 animate-in fade-in duration-150">
                            <div>
                              <label className="block text-[12.5px] font-extrabold text-[#3B0764] mb-1">
                                입금자명 <span className="text-red-500">*</span>
                              </label>
                              <input
                                type="text"
                                required
                                value={deliveryDepositor}
                                onChange={e => setDeliveryDepositor(e.target.value)}
                                placeholder="통장에 찍힐 입금자 성함을 입력하세요"
                                className="w-full px-3.5 py-2.5 text-[14px] rounded-xl border border-purple-300 bg-purple-50/20 focus:outline-none focus:border-[#5B21B6] focus:ring-1 focus:ring-[#5B21B6] text-gray-900 placeholder-gray-400"
                              />
                            </div>
                          </div>
                        ) : (
                          <p className="mt-2 text-[11.5px] font-bold text-[#5B21B6] pl-1">
                            ✓ 매장에서 결제를 마치신 경우 아래 보내는 분·받는 분 주소만 적어주시면 됩니다.
                          </p>
                        )}
                      </div>
                    </div>
                  )}

                  {senderFields.length > 0 && (
                    <div className="bg-slate-100 border border-slate-300 rounded-2xl p-3.5 sm:p-5 shadow-sm">
                      <h3 className="font-extrabold text-slate-800 mb-3.5 text-base flex items-center gap-2">
                        <span className="w-2 h-6 bg-slate-600 rounded-full inline-block"></span>
                        보내는 분 (발송인)
                      </h3>
                      <div>
                        {senderFields.map((f: any) => renderField(f, 'sender'))}
                      </div>
                    </div>
                  )}

                  {receiverFields.length > 0 && (
                    <div className="bg-[#F6F1EA] border border-[#E8DCC9] rounded-2xl p-3.5 sm:p-5 shadow-sm">
                      <h3 className="font-extrabold text-[#5C4D3C] mb-3.5 text-base flex items-center gap-2">
                        <span className="w-2 h-6 bg-[#8B7355] rounded-full inline-block"></span>
                        받는 분 (수령인)
                      </h3>
                      <div>
                        {receiverFields.map((f: any) => renderField(f, 'receiver'))}
                      </div>
                    </div>
                  )}

                  {otherFields.length > 0 && (
                    <div className={`${isStoreSignupForm ? 'bg-[#FBF8FF] border-purple-200' : 'bg-gray-100 border-gray-300'} border rounded-2xl p-3.5 sm:p-5 shadow-sm`}>
                      <h3 className="font-extrabold text-gray-800 mb-3.5 text-base flex items-center gap-2">
                        <span className={`w-2 h-6 ${isResumeForm ? 'bg-emerald-600' : isStoreSignupForm ? 'bg-[#5B21B6]' : 'bg-gray-500'} rounded-full inline-block`}></span>
                        {isResumeForm ? '지원자 이력서 정보' : (senderFields.length > 0 || receiverFields.length > 0) ? '기타 정보' : isStoreSignupForm ? '단골 등록 · 이름과 연락처를 남겨주세요' : '입력 정보'}
                      </h3>
                      <div>
                        {otherFields.map((f: any) => (
                          <div key={f.id} className="mb-3.5 last:mb-0">
                            {renderField(f, 'other')}
                            {lastPricedOtherField && f.id === lastPricedOtherField.id && (
                              <PricedTotalDepositBox
                                fields={data.fields}
                                quantities={itemQuantities}
                                accounts={accounts}
                              />
                            )}
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              );
            })()}
            
            {/* 고정 개인정보 수집 동의 */}
            <div className="pt-6">
              <label className="flex items-start gap-2.5 p-3 sm:p-4 rounded-xl border border-gray-300 cursor-pointer transition-colors bg-white hover:bg-gray-50 shadow-sm">
                <input type="checkbox" required className="w-4 h-4 mt-0.5 sm:mt-1 rounded border-gray-300 text-purple-700 focus:ring-purple-700 cursor-pointer" />
                <span className="text-sm sm:text-[15px] font-medium text-gray-800 leading-relaxed">
                  [필수] 개인정보 수집 및 이용에 동의합니다.
                </span>
              </label>
            </div>
            
            <div className="pt-6 sm:pt-8">
              <button 
                type="submit"
                className={`w-full py-4 ${isResumeForm ? 'bg-emerald-700 hover:bg-emerald-800 shadow-emerald-700/20' : 'bg-gradient-to-r from-[#4C1D95] to-[#6D28D9] hover:from-[#3B0764] hover:to-[#5B21B6] shadow-purple-900/20'} text-white rounded-xl font-extrabold text-lg active:transform active:scale-[0.99] transition-all shadow-lg`}
              >
                {data?.submitButtonText
                  ? data.submitButtonText
                  : isResumeForm
                    ? '이력서 제출하기'
                    : String(data?.formTitle || '').includes('단골')
                      ? '단골되기'
                      : '제출하기'}
              </button>
            </div>
          </form>
        </div>
      </div>
      
      <div className="mt-8 text-center text-sm text-stone-400 font-medium">
        Powered by{' '}
        <span className="text-purple-700 font-semibold">
          싹다폼
        </span>
      </div>

      {/* 카카오 우편번호 검색 모달 */}
      {isPostcodeOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
          <div className="bg-white w-full max-w-md rounded-2xl overflow-hidden shadow-2xl flex flex-col">
            <div className="flex justify-between items-center px-4 py-3 border-b border-gray-100 bg-gray-50">
              <h3 className="font-bold text-gray-800">주소 검색</h3>
              <button onClick={() => setIsPostcodeOpen(false)} className="text-gray-500 hover:text-gray-900 font-bold p-1">
                닫기 ✕
              </button>
            </div>
            <div className="h-[400px] w-full">
              <DaumPostcode onComplete={handleComplete} style={{ height: '100%' }} />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
