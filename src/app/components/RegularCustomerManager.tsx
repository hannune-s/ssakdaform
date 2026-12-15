"use client";

import { useState, useEffect, useMemo, useRef } from 'react';
import {
  Search,
  UserPlus,
  Check,
  Plus,
  Minus,
  Settings,
  Trash2,
  Calendar,
  Star,
  Clock,
  StickyNote,
  X,
  ShoppingBag,
  Users,
  Sparkles,
  Phone,
  Edit3
} from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { getEffectiveAdminStoreId } from '@/lib/storeSession';

interface CrmVisitItem {
  name: string;
  qty: number;
}

interface CrmVisitRecord {
  id: string;
  phoneDigits: string;
  customerName: string;
  visitDate: string; // YYYY-MM-DD
  items: CrmVisitItem[];
  totalQty: number;
  note?: string;
  recordedAt: string;
}

interface CrmMemberOverride {
  id: string;
  phoneDigits: string;
  name: string;
  phoneFormatted: string;
  memo?: string;
  isManual?: boolean;
  createdAt: string;
}

interface UnifiedCustomer {
  phoneDigits: string;
  phoneFormatted: string;
  last4: string;
  name: string;
  source: 'form' | 'manual';
  formTitle?: string;
  joinedAt: string;
  memo: string;
  overrideRowId?: string;
  visits: CrmVisitRecord[];
  visitCount: number;
  totalItemsBought: number;
  lastVisitDate: string | null;
}

function getTodayStr(): string {
  const d = new Date();
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

function normalizePhoneDigits(raw: string): string {
  return String(raw || '').replace(/\D/g, '');
}

function formatPhone(digits: string): string {
  const d = normalizePhoneDigits(digits);
  if (d.length === 11) return `${d.slice(0, 3)}-${d.slice(3, 7)}-${d.slice(7)}`;
  if (d.length === 10) return `${d.slice(0, 3)}-${d.slice(3, 6)}-${d.slice(6)}`;
  if (d.length === 8) return `${d.slice(0, 4)}-${d.slice(4)}`;
  return d;
}

function extractCustomerFromFormRow(row: any): {
  name: string;
  phoneDigits: string;
  formTitle: string;
  joinedAt: string;
} | null {
  const d = row?.data || {};
  const entries = Object.entries(d).filter(
    ([k]) =>
      !k.startsWith('_') &&
      k !== 'formTitle' &&
      k !== 'formId' &&
      k !== 'shortCode' &&
      k !== 'submittedAt'
  );

  let name = '';
  let phoneDigits = '';

  // 1. 키 이름 기반 추출
  for (const [key, val] of entries) {
    if (typeof val !== 'string' && typeof val !== 'number') continue;
    const strVal = String(val).trim();
    if (!strVal) continue;
    const kLower = key.toLowerCase();

    if (
      !phoneDigits &&
      (kLower.includes('연락처') ||
        kLower.includes('전화') ||
        kLower.includes('휴대폰') ||
        kLower.includes('핸드폰') ||
        kLower.includes('번호') ||
        kLower.includes('phone') ||
        kLower.includes('tel'))
    ) {
      const digits = normalizePhoneDigits(strVal);
      if (digits.length >= 8) phoneDigits = digits;
    }

    if (
      !name &&
      (kLower.includes('이름') ||
        kLower.includes('성함') ||
        kLower.includes('고객명') ||
        kLower.includes('신청자') ||
        kLower.includes('예약자') ||
        kLower.includes('닉네임') ||
        kLower.includes('name'))
    ) {
      name = strVal;
    }
  }

  // 2. 값 패턴 기반 보조 추출 (전화번호 형태)
  if (!phoneDigits) {
    for (const [, val] of entries) {
      if (typeof val !== 'string' && typeof val !== 'number') continue;
      const digits = normalizePhoneDigits(String(val));
      if (digits.length >= 10 && digits.length <= 11 && digits.startsWith('01')) {
        phoneDigits = digits;
        break;
      }
    }
  }

  if (!phoneDigits) return null;

  // 이름이 비어있으면 첫 번째 짧은 텍스트를 이름으로 보조 사용
  if (!name) {
    for (const [, val] of entries) {
      if (typeof val !== 'string') continue;
      const trimmed = val.trim();
      const digits = normalizePhoneDigits(trimmed);
      if (trimmed.length >= 1 && trimmed.length <= 12 && digits !== phoneDigits) {
        name = trimmed;
        break;
      }
    }
  }

  return {
    name: name || `단골(${phoneDigits.slice(-4)})`,
    phoneDigits,
    formTitle: String(d.formTitle || '간편폼 가입'),
    joinedAt: row.submitted_at || row.created_at || new Date().toISOString()
  };
}

function getDefaultProductsForStore(storeId: string): string[] {
  if (storeId === 'j00337') {
    return [
      '한우 고기듬뿍곰탕',
      '한우 육수곰탕',
      '반반 맛보기 세트',
      '한우 텔로우(서비스)'
    ];
  }
  return ['대표 상품 1', '대표 상품 2', '세트 상품', '서비스 증정'];
}

export default function RegularCustomerManager({
  externalSearchQuery = ''
}: {
  externalSearchQuery?: string;
}) {
  const [storeId, setStoreId] = useState<string>('');
  const [isLoading, setIsLoading] = useState(true);

  // 원본 데이터
  const [formCustomers, setFormCustomers] = useState<
    Array<{ name: string; phoneDigits: string; formTitle: string; joinedAt: string }>
  >([]);
  const [memberOverrides, setMemberOverrides] = useState<CrmMemberOverride[]>([]);
  const [visitRecords, setVisitRecords] = useState<CrmVisitRecord[]>([]);

  // 상품 버튼 설정
  const [configRowId, setConfigRowId] = useState<string | null>(null);
  const [products, setProducts] = useState<string[]>([]);
  const [isEditingProducts, setIsEditingProducts] = useState(false);
  const [newProductInput, setNewProductInput] = useState('');
  const [isSavingProducts, setIsSavingProducts] = useState(false);

  // 검색 & 날짜 & 선택 고객
  const [visitDate, setVisitDate] = useState<string>(getTodayStr());
  const [lookupQuery, setLookupQuery] = useState<string>('');
  const [selectedPhone, setSelectedPhone] = useState<string | null>(null);

  // 구매 수량 & 방문 메모
  const [selectedQuantities, setSelectedQuantities] = useState<Record<string, number>>({});
  const [visitNote, setVisitNote] = useState('');
  const [isSavingVisit, setIsSavingVisit] = useState(false);
  const [saveToast, setSaveToast] = useState('');

  // 사장님 비밀 메모 (고객별 영구 메모)
  const [memoDraft, setMemoDraft] = useState('');
  const [isSavingMemo, setIsSavingMemo] = useState(false);
  const [memoSavedBadge, setMemoSavedBadge] = useState(false);

  // 새 단골 수동 추가 모달
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [addName, setAddName] = useState('');
  const [addPhone, setAddPhone] = useState('');
  const [addMemo, setAddMemo] = useState('');
  const [isAddingMember, setIsAddingMember] = useState(false);

  // 하단 리스트 필터 & 정렬
  const [listFilter, setListFilter] = useState<'all' | 'today' | 'vip'>('all');
  const [sortBy, setSortBy] = useState<'recentVisit' | 'mostVisits' | 'recentJoin'>('recentVisit');

  const checkCardRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (externalSearchQuery) {
      setLookupQuery(externalSearchQuery);
    }
  }, [externalSearchQuery]);

  useEffect(() => {
    const sid = getEffectiveAdminStoreId();
    setStoreId(sid);
    loadAllCrmData(sid);
  }, []);

  async function loadAllCrmData(sid: string) {
    setIsLoading(true);
    try {
      const [formRes, hqRes] = await Promise.all([
        supabase
          .from('ssakdaform_responses')
          .select('id, form_id, data, submitted_at')
          .eq('store_id', sid)
          .not(
            'form_id',
            'in',
            '("delivery-preset","reservation-preset","order-preset","resume-preset")'
          )
          .order('submitted_at', { ascending: false }),
        supabase
          .from('ssakdaform_responses')
          .select('id, form_id, data, submitted_at')
          .eq('store_id', '__hq__')
          .in('form_id', [
            '__store_crm_config__',
            '__store_crm_member__',
            '__store_crm_visit__'
          ])
          .order('submitted_at', { ascending: false })
      ]);

      // 1. 간편폼 가입자 자동 추출
      const extracted: Array<{
        name: string;
        phoneDigits: string;
        formTitle: string;
        joinedAt: string;
      }> = [];
      (formRes.data || []).forEach((r: any) => {
        const parsed = extractCustomerFromFormRow(r);
        if (parsed) extracted.push(parsed);
      });
      setFormCustomers(extracted);

      // 2. 해당 매장의 CRM 설정 / 수동 단골 / 방문 기록 필터링
      const myHqRows = (hqRes.data || []).filter(
        (r: any) => r?.data?.targetStoreId === sid
      );

      const cfgRow = myHqRows.find((r: any) => r.form_id === '__store_crm_config__');
      if (cfgRow && Array.isArray(cfgRow.data?.products)) {
        setConfigRowId(String(cfgRow.id));
        setProducts(cfgRow.data.products);
      } else {
        setConfigRowId(null);
        setProducts(getDefaultProductsForStore(sid));
      }

      const overrides: CrmMemberOverride[] = myHqRows
        .filter((r: any) => r.form_id === '__store_crm_member__' && r.data?.phoneDigits)
        .map((r: any) => ({
          id: String(r.id),
          phoneDigits: String(r.data.phoneDigits),
          name: String(r.data.name || ''),
          phoneFormatted: String(r.data.phoneFormatted || formatPhone(r.data.phoneDigits)),
          memo: String(r.data.memo || ''),
          isManual: Boolean(r.data.isManual),
          createdAt: r.data.updatedAt || r.submitted_at || new Date().toISOString()
        }));
      setMemberOverrides(overrides);

      const visits: CrmVisitRecord[] = myHqRows
        .filter((r: any) => r.form_id === '__store_crm_visit__' && r.data?.phoneDigits)
        .map((r: any) => ({
          id: String(r.id),
          phoneDigits: String(r.data.phoneDigits),
          customerName: String(r.data.customerName || ''),
          visitDate: String(r.data.visitDate || getTodayStr()),
          items: Array.isArray(r.data.items) ? r.data.items : [],
          totalQty: Number(r.data.totalQty || 0),
          note: String(r.data.note || ''),
          recordedAt: r.data.recordedAt || r.submitted_at || new Date().toISOString()
        }))
        .sort((a, b) => {
          if (b.visitDate !== a.visitDate) return b.visitDate.localeCompare(a.visitDate);
          return new Date(b.recordedAt).getTime() - new Date(a.recordedAt).getTime();
        });
      setVisitRecords(visits);
    } catch (err) {
      console.error('CRM load error:', err);
    } finally {
      setIsLoading(false);
    }
  }

  // 간편폼 가입자 + 수동 단골 + 방문 이력을 phoneDigits 기준으로 하나로 통합
  const customers: UnifiedCustomer[] = useMemo(() => {
    const map = new Map<string, UnifiedCustomer>();

    // 간편폼 가입자 먼저 넣기 (최신 접수 기준)
    formCustomers.forEach(fc => {
      if (!map.has(fc.phoneDigits)) {
        map.set(fc.phoneDigits, {
          phoneDigits: fc.phoneDigits,
          phoneFormatted: formatPhone(fc.phoneDigits),
          last4: fc.phoneDigits.slice(-4),
          name: fc.name,
          source: 'form',
          formTitle: fc.formTitle,
          joinedAt: fc.joinedAt,
          memo: '',
          visits: [],
          visitCount: 0,
          totalItemsBought: 0,
          lastVisitDate: null
        });
      }
    });

    // 수동 단골 / 메모 오버라이드 병합
    memberOverrides.forEach(ov => {
      const existing = map.get(ov.phoneDigits);
      if (existing) {
        if (!existing.overrideRowId) {
          existing.overrideRowId = ov.id;
          if (ov.memo) existing.memo = ov.memo;
          if (ov.name) existing.name = ov.name;
        }
      } else {
        map.set(ov.phoneDigits, {
          phoneDigits: ov.phoneDigits,
          phoneFormatted: ov.phoneFormatted || formatPhone(ov.phoneDigits),
          last4: ov.phoneDigits.slice(-4),
          name: ov.name || `단골(${ov.phoneDigits.slice(-4)})`,
          source: 'manual',
          joinedAt: ov.createdAt,
          memo: ov.memo || '',
          overrideRowId: ov.id,
          visits: [],
          visitCount: 0,
          totalItemsBought: 0,
          lastVisitDate: null
        });
      }
    });

    // 방문 기록 연결
    visitRecords.forEach(v => {
      let c = map.get(v.phoneDigits);
      if (!c) {
        c = {
          phoneDigits: v.phoneDigits,
          phoneFormatted: formatPhone(v.phoneDigits),
          last4: v.phoneDigits.slice(-4),
          name: v.customerName || `단골(${v.phoneDigits.slice(-4)})`,
          source: 'manual',
          joinedAt: v.recordedAt,
          memo: '',
          visits: [],
          visitCount: 0,
          totalItemsBought: 0,
          lastVisitDate: null
        };
        map.set(v.phoneDigits, c);
      }
      c.visits.push(v);
      c.visitCount += 1;
      c.totalItemsBought += v.totalQty;
      if (!c.lastVisitDate || v.visitDate > c.lastVisitDate) {
        c.lastVisitDate = v.visitDate;
      }
    });

    return Array.from(map.values());
  }, [formCustomers, memberOverrides, visitRecords]);

  const selectedCustomer = useMemo(
    () => customers.find(c => c.phoneDigits === selectedPhone) || null,
    [customers, selectedPhone]
  );

  // 손님 선택 시 메모 입력창 동기화 & 수량 초기화
  const handleSelectCustomer = (c: UnifiedCustomer, scrollToCard = false) => {
    setSelectedPhone(c.phoneDigits);
    setMemoDraft(c.memo || '');
    setMemoSavedBadge(false);
    setSelectedQuantities({});
    setVisitNote('');
    setSaveToast('');
    if (scrollToCard) {
      setTimeout(() => {
        checkCardRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }, 60);
    }
  };

  // 뒷번호 4자리 또는 이름 실시간 검색 결과
  const lookupMatches = useMemo(() => {
    const q = lookupQuery.trim().toLowerCase();
    const qDigits = normalizePhoneDigits(q);
    if (!q) {
      // 검색어 비어 있을 때: 최근 방문/등록 단골 상위 6명 빠른 선택 칩으로 제공
      return [...customers]
        .sort((a, b) => {
          const da = a.lastVisitDate || a.joinedAt;
          const db = b.lastVisitDate || b.joinedAt;
          return db.localeCompare(da);
        })
        .slice(0, 6);
    }
    return customers.filter(c => {
      const nameMatch = c.name.toLowerCase().includes(q);
      const digitMatch = qDigits.length > 0 && c.phoneDigits.includes(qDigits);
      return nameMatch || digitMatch;
    });
  }, [customers, lookupQuery]);

  // 오늘 요약 통계
  const todayStr = getTodayStr();
  const todayVisits = useMemo(
    () => visitRecords.filter(v => v.visitDate === todayStr),
    [visitRecords, todayStr]
  );
  const todayUniqueCount = useMemo(
    () => new Set(todayVisits.map(v => v.phoneDigits)).size,
    [todayVisits]
  );
  const todayTotalQty = useMemo(
    () => todayVisits.reduce((sum, v) => sum + v.totalQty, 0),
    [todayVisits]
  );
  const vipCount = useMemo(
    () => customers.filter(c => c.visitCount >= 2).length,
    [customers]
  );

  // 하단 전체 리스트 필터 및 정렬
  const filteredList = useMemo(() => {
    const todayPhones = new Set(todayVisits.map(v => v.phoneDigits));
    let arr = customers.filter(c => {
      if (listFilter === 'today') return todayPhones.has(c.phoneDigits);
      if (listFilter === 'vip') return c.visitCount >= 2;
      return true;
    });

    arr = [...arr].sort((a, b) => {
      if (sortBy === 'mostVisits') {
        if (b.visitCount !== a.visitCount) return b.visitCount - a.visitCount;
        return b.totalItemsBought - a.totalItemsBought;
      }
      if (sortBy === 'recentJoin') {
        return new Date(b.joinedAt).getTime() - new Date(a.joinedAt).getTime();
      }
      // recentVisit
      const va = a.lastVisitDate || '0000-00-00';
      const vb = b.lastVisitDate || '0000-00-00';
      if (vb !== va) return vb.localeCompare(va);
      return new Date(b.joinedAt).getTime() - new Date(a.joinedAt).getTime();
    });
    return arr;
  }, [customers, listFilter, sortBy, todayVisits]);

  // 상품 수량 +/-
  const adjustProductQty = (productName: string, delta: number) => {
    setSelectedQuantities(prev => {
      const next = Math.max(0, (prev[productName] || 0) + delta);
      const copy = { ...prev };
      if (next === 0) delete copy[productName];
      else copy[productName] = next;
      return copy;
    });
  };

  const currentTotalQty = Object.values(selectedQuantities).reduce((s, n) => s + n, 0);

  // 방문 & 구매 기록 저장
  const handleSaveVisit = async () => {
    if (!selectedCustomer || !storeId) return;
    setIsSavingVisit(true);
    setSaveToast('');

    const items: CrmVisitItem[] = Object.entries(selectedQuantities)
      .filter(([, qty]) => qty > 0)
      .map(([name, qty]) => ({ name, qty }));

    const totalQty = items.reduce((s, it) => s + it.qty, 0);
    const recordedAt = new Date().toISOString();

    const payload = {
      targetStoreId: storeId,
      phoneDigits: selectedCustomer.phoneDigits,
      customerName: selectedCustomer.name,
      visitDate,
      items,
      totalQty,
      note: visitNote.trim(),
      recordedAt
    };

    try {
      const { data: inserted, error } = await supabase
        .from('ssakdaform_responses')
        .insert([
          {
            store_id: '__hq__',
            form_id: '__store_crm_visit__',
            status: '방문체크',
            data: payload
          }
        ])
        .select('id, submitted_at, data')
        .maybeSingle();

      if (error) throw error;

      const newRec: CrmVisitRecord = {
        id: String(inserted?.id || Date.now()),
        phoneDigits: payload.phoneDigits,
        customerName: payload.customerName,
        visitDate: payload.visitDate,
        items: payload.items,
        totalQty: payload.totalQty,
        note: payload.note,
        recordedAt: payload.recordedAt
      };

      setVisitRecords(prev =>
        [newRec, ...prev].sort((a, b) => {
          if (b.visitDate !== a.visitDate) return b.visitDate.localeCompare(a.visitDate);
          return new Date(b.recordedAt).getTime() - new Date(a.recordedAt).getTime();
        })
      );

      setSelectedQuantities({});
      setVisitNote('');
      const summaryText =
        items.length > 0
          ? items.map(i => `${i.name} ${i.qty}`).join(', ')
          : '방문 체크';
      setSaveToast(
        `${selectedCustomer.name} 님 (${visitDate}) — ${summaryText} 저장 완료!`
      );
      setTimeout(() => setSaveToast(''), 3500);
    } catch (err: any) {
      alert('방문 기록 저장 실패: ' + (err.message || '오류가 발생했습니다.'));
    } finally {
      setIsSavingVisit(false);
    }
  };

  // 잘못 체크한 방문 기록 삭제
  const handleDeleteVisit = async (visitId: string) => {
    if (!confirm('이 방문 기록을 삭제할까요?')) return;
    try {
      const { error } = await supabase
        .from('ssakdaform_responses')
        .delete()
        .eq('id', visitId);
      if (error) throw error;
      setVisitRecords(prev => prev.filter(v => v.id !== visitId));
    } catch (err: any) {
      alert('삭제 실패: ' + (err.message || '오류'));
    }
  };

  // 고객 영구 메모 저장
  const handleSaveMemo = async () => {
    if (!selectedCustomer || !storeId) return;
    setIsSavingMemo(true);
    setMemoSavedBadge(false);

    const payload = {
      targetStoreId: storeId,
      phoneDigits: selectedCustomer.phoneDigits,
      name: selectedCustomer.name,
      phoneFormatted: selectedCustomer.phoneFormatted,
      memo: memoDraft.trim(),
      isManual: selectedCustomer.source === 'manual',
      updatedAt: new Date().toISOString()
    };

    try {
      if (selectedCustomer.overrideRowId) {
        const { error } = await supabase
          .from('ssakdaform_responses')
          .update({ data: payload })
          .eq('id', selectedCustomer.overrideRowId);
        if (error) throw error;

        setMemberOverrides(prev =>
          prev.map(m =>
            m.id === selectedCustomer.overrideRowId
              ? { ...m, memo: payload.memo, createdAt: payload.updatedAt }
              : m
          )
        );
      } else {
        const { data: inserted, error } = await supabase
          .from('ssakdaform_responses')
          .insert([
            {
              store_id: '__hq__',
              form_id: '__store_crm_member__',
              status: '단골메모',
              data: payload
            }
          ])
          .select('id')
          .maybeSingle();
        if (error) throw error;

        if (inserted) {
          setMemberOverrides(prev => [
            {
              id: String(inserted.id),
              phoneDigits: payload.phoneDigits,
              name: payload.name,
              phoneFormatted: payload.phoneFormatted,
              memo: payload.memo,
              isManual: payload.isManual,
              createdAt: payload.updatedAt
            },
            ...prev
          ]);
        }
      }
      setMemoSavedBadge(true);
      setTimeout(() => setMemoSavedBadge(false), 2000);
    } catch (err: any) {
      alert('메모 저장 실패: ' + (err.message || '오류'));
    } finally {
      setIsSavingMemo(false);
    }
  };

  // 상품 버튼 목록 저장
  const saveProductsToDb = async (nextProducts: string[]) => {
    if (!storeId) return;
    setIsSavingProducts(true);
    const payload = {
      targetStoreId: storeId,
      products: nextProducts,
      updatedAt: new Date().toISOString()
    };
    try {
      if (configRowId) {
        const { error } = await supabase
          .from('ssakdaform_responses')
          .update({ data: payload })
          .eq('id', configRowId);
        if (error) throw error;
      } else {
        const { data: inserted, error } = await supabase
          .from('ssakdaform_responses')
          .insert([
            {
              store_id: '__hq__',
              form_id: '__store_crm_config__',
              status: '단골상품설정',
              data: payload
            }
          ])
          .select('id')
          .maybeSingle();
        if (error) throw error;
        if (inserted) setConfigRowId(String(inserted.id));
      }
      setProducts(nextProducts);
    } catch (err: any) {
      alert('상품 버튼 저장 실패: ' + (err.message || '오류'));
    } finally {
      setIsSavingProducts(false);
    }
  };

  const handleAddProductButton = async () => {
    const trimmed = newProductInput.trim();
    if (!trimmed) return;
    if (products.includes(trimmed)) {
      alert('이미 등록된 상품 이름입니다.');
      return;
    }
    setNewProductInput('');
    await saveProductsToDb([...products, trimmed]);
  };

  const handleRemoveProductButton = async (nameToRemove: string) => {
    const next = products.filter(p => p !== nameToRemove);
    await saveProductsToDb(next);
  };

  // 새 단골 수동 등록
  const handleAddManualMember = async (e: React.FormEvent) => {
    e.preventDefault();
    const digits = normalizePhoneDigits(addPhone);
    const trimmedName = addName.trim();
    if (!trimmedName) {
      alert('손님 성함(또는 호칭)을 입력해 주세요.');
      return;
    }
    if (digits.length < 4) {
      alert('휴대폰 번호(최소 뒷번호 4자리 이상)를 입력해 주세요.');
      return;
    }

    // 이미 등록된 번호면 바로 해당 고객 선택
    const already = customers.find(c => c.phoneDigits === digits);
    if (already) {
      setIsAddModalOpen(false);
      handleSelectCustomer(already, true);
      alert('이미 등록된 번호여서 해당 단골 카드를 열었습니다.');
      return;
    }

    setIsAddingMember(true);
    const payload = {
      targetStoreId: storeId,
      phoneDigits: digits,
      name: trimmedName,
      phoneFormatted: formatPhone(digits),
      memo: addMemo.trim(),
      isManual: true,
      updatedAt: new Date().toISOString()
    };

    try {
      const { data: inserted, error } = await supabase
        .from('ssakdaform_responses')
        .insert([
          {
            store_id: '__hq__',
            form_id: '__store_crm_member__',
            status: '직접등록단골',
            data: payload
          }
        ])
        .select('id')
        .maybeSingle();
      if (error) throw error;

      if (inserted) {
        setMemberOverrides(prev => [
          {
            id: String(inserted.id),
            phoneDigits: payload.phoneDigits,
            name: payload.name,
            phoneFormatted: payload.phoneFormatted,
            memo: payload.memo,
            isManual: true,
            createdAt: payload.updatedAt
          },
          ...prev
        ]);
      }

      setIsAddModalOpen(false);
      setAddName('');
      setAddPhone('');
      setAddMemo('');
      setLookupQuery(digits.slice(-4));
      setSelectedPhone(digits);
      setMemoDraft(payload.memo);
      setSelectedQuantities({});
    } catch (err: any) {
      alert('단골 등록 실패: ' + (err.message || '오류'));
    } finally {
      setIsAddingMember(false);
    }
  };

  const openAddModalWithPrefill = () => {
    const q = lookupQuery.trim();
    const digits = normalizePhoneDigits(q);
    if (digits.length >= 4 && digits.length === q.replace(/-/g, '').length) {
      setAddPhone(digits.length === 4 ? `010-` : q);
      setAddName('');
    } else {
      setAddName(q);
      setAddPhone('');
    }
    setAddMemo('');
    setIsAddModalOpen(true);
  };

  return (
    <div className="w-full max-w-4xl mx-auto space-y-5 pb-12">
      {/* 0. 상단 3종 요약 카드 */}
      <div className="grid grid-cols-3 gap-2.5 sm:gap-4">
        <div className="bg-white rounded-2xl p-3.5 sm:p-5 border border-purple-100 shadow-xs">
          <div className="flex items-center gap-1.5 text-[11px] sm:text-xs font-bold text-gray-500">
            <Users className="w-3.5 h-3.5 text-[#5B21B6]" />
            <span>등록 단골</span>
          </div>
          <p className="mt-1.5 text-xl sm:text-3xl font-black text-gray-900">
            {customers.length}
            <span className="text-xs sm:text-sm font-bold text-gray-500 ml-0.5">명</span>
          </p>
        </div>

        <div className="bg-white rounded-2xl p-3.5 sm:p-5 border border-amber-100 shadow-xs">
          <div className="flex items-center gap-1.5 text-[11px] sm:text-xs font-bold text-gray-500">
            <Calendar className="w-3.5 h-3.5 text-amber-600" />
            <span>오늘 방문</span>
          </div>
          <p className="mt-1.5 text-xl sm:text-3xl font-black text-amber-600">
            {todayUniqueCount}
            <span className="text-xs sm:text-sm font-bold text-gray-500 ml-0.5">명</span>
            {todayTotalQty > 0 && (
              <span className="hidden sm:inline text-xs font-bold text-amber-700/80 ml-1.5">
                ({todayTotalQty}개)
              </span>
            )}
          </p>
        </div>

        <div className="bg-white rounded-2xl p-3.5 sm:p-5 border border-emerald-100 shadow-xs">
          <div className="flex items-center gap-1.5 text-[11px] sm:text-xs font-bold text-gray-500">
            <Star className="w-3.5 h-3.5 text-emerald-600" />
            <span>2회+ 찐단골</span>
          </div>
          <p className="mt-1.5 text-xl sm:text-3xl font-black text-emerald-600">
            {vipCount}
            <span className="text-xs sm:text-sm font-bold text-gray-500 ml-0.5">명</span>
          </p>
        </div>
      </div>

      {/* 1단: 뒷번호 4자리 즉시 검색 & 날짜 선택 */}
      <section className="bg-white rounded-3xl p-5 sm:p-6 border border-gray-200/80 shadow-xs space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <div>
            <h2 className="text-base sm:text-lg font-black text-gray-900 flex items-center gap-2">
              <Sparkles className="w-5 h-5 text-amber-500" />
              <span>단골 방문 체크 (뒷번호 4자리)</span>
            </h2>
            <p className="text-xs text-gray-500 font-medium mt-0.5">
              간편폼으로 가입한 손님이 자동 연동됩니다. 뒷번호 4자리만 쳐서 바로 체크하세요!
            </p>
          </div>

          <div className="flex items-center gap-2 self-start sm:self-auto">
            <input
              type="date"
              value={visitDate}
              onChange={e => setVisitDate(e.target.value)}
              className="px-3 py-2 rounded-xl border border-gray-300 bg-gray-50 text-xs font-bold text-gray-800 focus:outline-none focus:border-[#5B21B6]"
            />
            <button
              type="button"
              onClick={() => {
                setAddName('');
                setAddPhone('');
                setAddMemo('');
                setIsAddModalOpen(true);
              }}
              className="inline-flex items-center gap-1 px-3 py-2 rounded-xl bg-gray-900 hover:bg-gray-800 text-white text-xs font-extrabold transition-colors whitespace-nowrap"
            >
              <UserPlus className="w-3.5 h-3.5" />
              <span>새 단골 등록</span>
            </button>
          </div>
        </div>

        {/* 뒷번호 4자리 검색 입력 */}
        <div className="relative">
          <input
            type="text"
            inputMode="search"
            value={lookupQuery}
            onChange={e => setLookupQuery(e.target.value)}
            placeholder="휴대폰 뒷번호 4자리 또는 이름 입력 (예: 1234)"
            className="w-full pl-4 pr-11 py-3.5 rounded-2xl border-2 border-purple-200 bg-purple-50/30 focus:bg-white focus:border-[#5B21B6] focus:ring-2 focus:ring-purple-100 text-sm sm:text-base font-extrabold text-gray-900 placeholder:font-medium placeholder:text-gray-400 outline-none transition-all"
          />
          {lookupQuery ? (
            <button
              type="button"
              onClick={() => setLookupQuery('')}
              className="absolute right-3 top-1/2 -translate-y-1/2 p-1.5 rounded-full text-gray-400 hover:text-gray-700 hover:bg-gray-100"
              aria-label="검색어 지우기"
            >
              <X className="w-4 h-4" />
            </button>
          ) : (
            <Search className="w-5 h-5 text-purple-400 absolute right-4 top-1/2 -translate-y-1/2 pointer-events-none" />
          )}
        </div>

        {/* 빠른 선택 후보 리스트 */}
        {isLoading ? (
          <p className="text-xs text-gray-400 text-center py-4 font-medium">
            단골 명단을 불러오는 중...
          </p>
        ) : lookupMatches.length === 0 ? (
          <div className="rounded-2xl bg-gray-50 border border-dashed border-gray-300 p-4 text-center space-y-2.5">
            <p className="text-xs sm:text-sm font-bold text-gray-600">
              {lookupQuery.trim()
                ? `"${lookupQuery}" 와 일치하는 등록 단골이 아직 없어요.`
                : '아직 등록된 단골이 없습니다. 간편폼 가입자가 생기거나 아래 버튼으로 직접 등록해 보세요!'}
            </p>
            <button
              type="button"
              onClick={openAddModalWithPrefill}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#5B21B6] hover:bg-[#4C1D95] text-white text-xs font-extrabold shadow-xs transition-colors"
            >
              <UserPlus className="w-3.5 h-3.5" />
              <span>
                {lookupQuery.trim()
                  ? `"${lookupQuery}" 새 단골로 바로 추가하기`
                  : '첫 단골 직접 등록하기'}
              </span>
            </button>
          </div>
        ) : (
          <div className="space-y-2">
            <p className="text-[11px] font-bold text-gray-400 px-1">
              {lookupQuery.trim()
                ? `검색 결과 ${lookupMatches.length}명 — 터치해서 방문 체크하세요`
                : '최근 단골 빠른 선택 (터치하면 바로 체크)'}
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {lookupMatches.map(c => {
                const isSelected = selectedPhone === c.phoneDigits;
                return (
                  <button
                    key={c.phoneDigits}
                    type="button"
                    onClick={() => handleSelectCustomer(c, false)}
                    className={`text-left p-3.5 rounded-2xl border-2 transition-all flex items-center justify-between gap-2 ${
                      isSelected
                        ? 'border-[#5B21B6] bg-purple-50/70 shadow-sm'
                        : 'border-gray-100 bg-gray-50/60 hover:border-purple-200 hover:bg-white'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="font-black text-gray-900 text-sm sm:text-[15px]">
                          {c.name}
                        </span>
                        <span className="text-xs font-bold text-gray-500">
                          {c.phoneFormatted.slice(0, -4)}
                          <b className="text-[#5B21B6]">{c.last4}</b>
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5 mt-1 text-[11px] font-semibold text-gray-500">
                        <span
                          className={`px-1.5 py-0.5 rounded font-extrabold ${
                            c.visitCount >= 3
                              ? 'bg-amber-100 text-amber-800'
                              : c.visitCount >= 1
                              ? 'bg-emerald-50 text-emerald-700'
                              : 'bg-gray-200/70 text-gray-600'
                          }`}
                        >
                          방문 {c.visitCount}회
                        </span>
                        {c.lastVisitDate && <span>최근 {c.lastVisitDate.slice(5)}</span>}
                        {c.memo && (
                          <span className="truncate max-w-[130px] text-purple-700">
                            · {c.memo}
                          </span>
                        )}
                      </div>
                    </div>
                    <span
                      className={`shrink-0 px-2.5 py-1 rounded-lg text-[11px] font-extrabold ${
                        isSelected
                          ? 'bg-[#5B21B6] text-white'
                          : 'bg-white border border-gray-200 text-gray-700'
                      }`}
                    >
                      {isSelected ? '선택됨' : '선택'}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </section>

      {/* 2단: 선택한 손님 — 원터치 상품 버튼 체크 & 비밀 메모 & 방문 이력 */}
      {selectedCustomer && (
        <section
          ref={checkCardRef}
          className="bg-white rounded-3xl p-5 sm:p-6 border-2 border-[#5B21B6]/30 shadow-md space-y-5"
        >
          {/* 선택한 손님 헤더 */}
          <div className="flex items-start justify-between gap-3 pb-4 border-b border-gray-100">
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h3 className="text-lg sm:text-xl font-black text-gray-900">
                  {selectedCustomer.name} 님
                </h3>
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-purple-100 text-[#5B21B6] text-xs font-extrabold">
                  <Phone className="w-3 h-3" />
                  {selectedCustomer.phoneFormatted}
                </span>
                <span className="px-2 py-0.5 rounded-full bg-gray-100 text-gray-600 text-[11px] font-bold">
                  {selectedCustomer.source === 'form'
                    ? selectedCustomer.formTitle || '간편폼 가입'
                    : '직접 등록'}
                </span>
              </div>
              <p className="text-xs sm:text-sm font-bold text-gray-600 mt-1.5">
                누적 방문 <b className="text-[#5B21B6]">{selectedCustomer.visitCount}회</b> · 누적 구매{' '}
                <b className="text-emerald-700">{selectedCustomer.totalItemsBought}개</b>
                {selectedCustomer.lastVisitDate && (
                  <span className="text-gray-400 font-semibold">
                    {' '}
                    · 최근 방문 {selectedCustomer.lastVisitDate}
                  </span>
                )}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setSelectedPhone(null)}
              className="p-2 rounded-xl text-gray-400 hover:text-gray-700 hover:bg-gray-100"
              aria-label="선택 닫기"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          {/* 나만 보는 단골 한 줄 메모 */}
          <div className="bg-amber-50/60 border border-amber-200/80 rounded-2xl p-3.5 space-y-2">
            <div className="flex items-center justify-between">
              <label className="text-xs font-extrabold text-amber-900 flex items-center gap-1.5">
                <StickyNote className="w-3.5 h-3.5 text-amber-600" />
                <span>사장님 비밀 메모 (나만 보는 손님 취향·특징)</span>
              </label>
              {memoSavedBadge && (
                <span className="text-[11px] font-extrabold text-emerald-700 flex items-center gap-0.5">
                  <Check className="w-3.5 h-3.5" /> 저장됨
                </span>
              )}
            </div>
            <div className="flex gap-2">
              <input
                type="text"
                value={memoDraft}
                onChange={e => setMemoDraft(e.target.value)}
                placeholder="예) 아이 먹일 육수 자주 구매 / 텔로우 좋아하심"
                className="flex-1 px-3 py-2 rounded-xl border border-amber-200 bg-white text-xs sm:text-sm font-medium text-gray-800 focus:outline-none focus:border-amber-500"
              />
              <button
                type="button"
                onClick={handleSaveMemo}
                disabled={isSavingMemo}
                className="px-3.5 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 disabled:opacity-60 text-white text-xs font-extrabold shrink-0 transition-colors"
              >
                {isSavingMemo ? '저장 중' : '메모 저장'}
              </button>
            </div>
          </div>

          {/* 상품 버튼 터치 영역 */}
          <div className="space-y-3">
            {/* 방문 날짜 선택 바 (오늘 / 어제 / 지난 날짜 직접 선택) */}
            <div className="flex flex-wrap items-center justify-between gap-2 bg-purple-50/60 border border-purple-200/80 rounded-2xl px-3.5 py-2.5">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-xs font-extrabold text-[#3B0764] flex items-center gap-1">
                  <Calendar className="w-3.5 h-3.5 text-[#5B21B6]" />
                  <span>방문 날짜</span>
                </span>
                <input
                  type="date"
                  value={visitDate}
                  onChange={e => setVisitDate(e.target.value)}
                  className="px-2.5 py-1.5 rounded-xl border border-purple-300 bg-white text-xs sm:text-sm font-extrabold text-gray-900 focus:outline-none focus:border-[#5B21B6] cursor-pointer"
                />
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => setVisitDate(getTodayStr())}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-extrabold transition-colors ${
                      visitDate === getTodayStr()
                        ? 'bg-[#5B21B6] text-white'
                        : 'bg-white border border-purple-200 text-purple-800 hover:bg-purple-100'
                    }`}
                  >
                    오늘
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const d = new Date();
                      d.setDate(d.getDate() - 1);
                      const y = d.getFullYear();
                      const m = String(d.getMonth() + 1).padStart(2, '0');
                      const day = String(d.getDate()).padStart(2, '0');
                      setVisitDate(`${y}-${m}-${day}`);
                    }}
                    className="px-2.5 py-1 rounded-lg bg-white border border-purple-200 text-purple-800 hover:bg-purple-100 text-[11px] font-extrabold transition-colors"
                  >
                    어제
                  </button>
                </div>
              </div>
              {visitDate !== getTodayStr() && (
                <span className="text-[11px] font-extrabold text-amber-700 bg-amber-100 px-2.5 py-0.5 rounded-full">
                  지난 날짜 입력 중 ({visitDate})
                </span>
              )}
            </div>

            <div className="flex items-center justify-between gap-2">
              <h4 className="text-xs sm:text-sm font-extrabold text-gray-800 flex items-center gap-1.5">
                <ShoppingBag className="w-4 h-4 text-[#5B21B6]" />
                <span>
                  구매 · 증정 상품 선택{' '}
                  <span className="text-gray-400 font-semibold">(버튼 누를 때마다 +1)</span>
                </span>
              </h4>
              <button
                type="button"
                onClick={() => setIsEditingProducts(prev => !prev)}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-gray-100 hover:bg-gray-200 text-gray-700 text-[11px] font-extrabold transition-colors shrink-0"
              >
                <Settings className="w-3.5 h-3.5" />
                <span>{isEditingProducts ? '편집 닫기' : '상품 버튼 편집'}</span>
              </button>
            </div>

            {/* 상품 버튼 편집기 (토글) */}
            {isEditingProducts && (
              <div className="rounded-2xl bg-gray-50 border border-gray-200 p-4 space-y-3">
                <p className="text-xs font-bold text-gray-600">
                  매장에서 자주 체크하는 상품 버튼을 자유롭게 추가하거나 지울 수 있어요.
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {products.map(p => (
                    <span
                      key={p}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-white border border-gray-300 text-xs font-bold text-gray-800"
                    >
                      <span>{p}</span>
                      <button
                        type="button"
                        onClick={() => handleRemoveProductButton(p)}
                        disabled={isSavingProducts}
                        className="text-gray-400 hover:text-red-500"
                        aria-label={`${p} 삭제`}
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </span>
                  ))}
                </div>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={newProductInput}
                    onChange={e => setNewProductInput(e.target.value)}
                    onKeyDown={e => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        handleAddProductButton();
                      }
                    }}
                    placeholder="새 상품 버튼 이름 입력 (예: 도가니탕 1팩)"
                    className="flex-1 px-3 py-2 rounded-xl border border-gray-300 bg-white text-xs sm:text-sm font-medium focus:outline-none focus:border-[#5B21B6]"
                  />
                  <button
                    type="button"
                    onClick={handleAddProductButton}
                    disabled={isSavingProducts}
                    className="px-4 py-2 rounded-xl bg-[#5B21B6] hover:bg-[#4C1D95] text-white text-xs font-extrabold shrink-0"
                  >
                    + 추가
                  </button>
                </div>
              </div>
            )}

            {/* 큰 상품 터치 버튼 그리드 */}
            <div className="grid grid-cols-2 sm:grid-cols-2 gap-2.5">
              {products.map(prod => {
                const qty = selectedQuantities[prod] || 0;
                const active = qty > 0;
                return (
                  <div
                    key={prod}
                    className={`rounded-2xl border-2 p-3 sm:p-3.5 transition-all flex items-center justify-between gap-2 select-none ${
                      active
                        ? 'border-[#5B21B6] bg-purple-50/70 shadow-xs'
                        : 'border-gray-200 bg-white hover:border-purple-200'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => adjustProductQty(prod, 1)}
                      className="flex-1 text-left min-w-0 py-0.5 active:scale-[0.98] transition-transform"
                    >
                      <span
                        className={`block text-xs sm:text-sm font-extrabold break-keep ${
                          active ? 'text-[#3B0764]' : 'text-gray-800'
                        }`}
                      >
                        {prod}
                      </span>
                      <span className="text-[11px] font-semibold text-gray-400">
                        {active ? `${qty}개 선택됨` : '터치해서 +1'}
                      </span>
                    </button>

                    <div className="flex items-center gap-1 shrink-0">
                      {active && (
                        <button
                          type="button"
                          onClick={() => adjustProductQty(prod, -1)}
                          className="w-7 h-7 rounded-lg bg-white border border-purple-200 text-purple-700 hover:bg-purple-100 flex items-center justify-center"
                          aria-label={`${prod} 수량 감소`}
                        >
                          <Minus className="w-3.5 h-3.5" />
                        </button>
                      )}
                      {active && (
                        <span className="w-6 text-center text-sm font-black text-[#5B21B6]">
                          {qty}
                        </span>
                      )}
                      <button
                        type="button"
                        onClick={() => adjustProductQty(prod, 1)}
                        className={`w-7 h-7 rounded-lg flex items-center justify-center transition-colors ${
                          active
                            ? 'bg-[#5B21B6] text-white hover:bg-[#4C1D95]'
                            : 'bg-gray-100 text-gray-600 hover:bg-purple-100 hover:text-[#5B21B6]'
                        }`}
                        aria-label={`${prod} 수량 증가`}
                      >
                        <Plus className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* 이번 방문 한 줄 메모 + 저장 버튼 */}
            <div className="flex flex-col sm:flex-row gap-2.5 pt-1">
              <input
                type="text"
                value={visitNote}
                onChange={e => setVisitNote(e.target.value)}
                placeholder="이번 방문 메모 (선택 · 예: 지인 선물용 포장)"
                className="flex-1 px-3.5 py-2.5 rounded-xl border border-gray-300 text-xs sm:text-sm font-medium focus:outline-none focus:border-[#5B21B6]"
              />
              <button
                type="button"
                onClick={handleSaveVisit}
                disabled={isSavingVisit}
                className="px-6 py-3 rounded-xl bg-[#5B21B6] hover:bg-[#3B0764] disabled:opacity-60 text-white font-black text-sm shadow-sm transition-colors flex items-center justify-center gap-1.5 whitespace-nowrap"
              >
                <Check className="w-4 h-4" />
                <span>
                  {isSavingVisit
                    ? '저장 중...'
                    : currentTotalQty > 0
                    ? `${visitDate.slice(5)} 방문 · 구매 저장 (${currentTotalQty}개)`
                    : `${visitDate.slice(5)} 방문만 체크 저장`}
                </span>
              </button>
            </div>

            {saveToast && (
              <div className="rounded-xl bg-emerald-50 border border-emerald-200 px-4 py-2.5 text-xs sm:text-sm font-extrabold text-emerald-800 flex items-center gap-2">
                <Check className="w-4 h-4 shrink-0" />
                <span>{saveToast}</span>
              </div>
            )}
          </div>

          {/* 선택한 손님의 날짜별 방문 히스토리 */}
          <div className="pt-4 border-t border-gray-100 space-y-2.5">
            <h4 className="text-xs font-extrabold text-gray-500 flex items-center gap-1.5">
              <Clock className="w-3.5 h-3.5" />
              <span>
                {selectedCustomer.name} 님 다녀간 기록 ({selectedCustomer.visits.length}건)
              </span>
            </h4>

            {selectedCustomer.visits.length === 0 ? (
              <p className="text-xs text-gray-400 py-3 text-center bg-gray-50 rounded-xl">
                아직 방문 기록이 없습니다. 위에서 상품 버튼을 눌러 첫 방문을 체크해 보세요!
              </p>
            ) : (
              <div className="space-y-1.5 max-h-60 overflow-y-auto pr-1">
                {selectedCustomer.visits.map(v => (
                  <div
                    key={v.id}
                    className="flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl bg-gray-50 border border-gray-100 text-xs"
                  >
                    <div className="min-w-0 flex flex-wrap items-center gap-1.5">
                      <span className="font-extrabold text-gray-800 bg-white px-2 py-0.5 rounded border border-gray-200">
                        {v.visitDate}
                      </span>
                      {v.items.length > 0 ? (
                        v.items.map((it, idx) => (
                          <span
                            key={idx}
                            className="px-2 py-0.5 rounded-full bg-purple-100 text-[#4C1D95] font-bold"
                          >
                            {it.name} × {it.qty}
                          </span>
                        ))
                      ) : (
                        <span className="text-gray-500 font-semibold">매장 방문</span>
                      )}
                      {v.note && (
                        <span className="text-gray-500 font-medium">({v.note})</span>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => handleDeleteVisit(v.id)}
                      className="p-1.5 rounded-lg text-gray-400 hover:text-red-600 hover:bg-red-50 shrink-0"
                      title="기록 삭제"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>
      )}

      {/* 3단: 전체 단골 명단 테이블 / 카드 */}
      <section className="bg-white rounded-3xl p-5 sm:p-6 border border-gray-200/80 shadow-xs space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-1.5 flex-wrap">
            {(
              [
                { key: 'all', label: `전체 단골 (${customers.length})` },
                { key: 'today', label: `오늘 방문 (${todayUniqueCount})` },
                { key: 'vip', label: `2회+ 찐단골 (${vipCount})` }
              ] as const
            ).map(t => (
              <button
                key={t.key}
                type="button"
                onClick={() => setListFilter(t.key)}
                className={`px-3.5 py-1.5 rounded-full text-xs font-extrabold transition-colors ${
                  listFilter === t.key
                    ? 'bg-[#5B21B6] text-white shadow-xs'
                    : 'bg-gray-100 text-gray-600 hover:bg-gray-200'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          <select
            value={sortBy}
            onChange={e => setSortBy(e.target.value as any)}
            className="self-start sm:self-auto px-3 py-1.5 rounded-xl border border-gray-200 bg-gray-50 text-xs font-bold text-gray-700 focus:outline-none"
          >
            <option value="recentVisit">최근 방문순</option>
            <option value="mostVisits">방문 많은 순</option>
            <option value="recentJoin">최근 가입순</option>
          </select>
        </div>

        {isLoading ? (
          <p className="text-xs text-gray-400 py-8 text-center">불러오는 중...</p>
        ) : filteredList.length === 0 ? (
          <div className="py-10 text-center text-xs text-gray-400 font-medium bg-gray-50/70 rounded-2xl">
            {listFilter === 'today'
              ? '오늘 아직 체크된 단골 방문 기록이 없습니다.'
              : listFilter === 'vip'
              ? '아직 2회 이상 방문한 단골이 없습니다.'
              : '등록된 단골이 아직 없습니다.'}
          </div>
        ) : (
          <div className="divide-y divide-gray-100">
            {filteredList.map(c => {
              const latestVisit = c.visits[0];
              return (
                <div
                  key={c.phoneDigits}
                  className="py-3.5 flex items-center justify-between gap-3 hover:bg-gray-50/60 px-2 rounded-xl transition-colors"
                >
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-black text-gray-900 text-sm sm:text-[15px]">
                        {c.name}
                      </span>
                      <span className="text-xs font-semibold text-gray-500">
                        {c.phoneFormatted.slice(0, -4)}
                        <b className="text-[#5B21B6]">{c.last4}</b>
                      </span>
                      <span
                        className={`px-2 py-0.5 rounded-full text-[11px] font-extrabold ${
                          c.visitCount >= 3
                            ? 'bg-amber-100 text-amber-800'
                            : c.visitCount >= 1
                            ? 'bg-emerald-50 text-emerald-700'
                            : 'bg-gray-100 text-gray-500'
                        }`}
                      >
                        {c.visitCount >= 3 ? `★ ${c.visitCount}회 방문` : `${c.visitCount}회 방문`}
                      </span>
                      {c.totalItemsBought > 0 && (
                        <span className="text-[11px] font-bold text-gray-500">
                          누적 {c.totalItemsBought}개
                        </span>
                      )}
                    </div>

                    <div className="flex items-center gap-2 flex-wrap text-[11.5px] text-gray-500">
                      {latestVisit ? (
                        <span>
                          최근 {latestVisit.visitDate}:{' '}
                          <b className="text-gray-700">
                            {latestVisit.items.length > 0
                              ? latestVisit.items
                                  .map(i => `${i.name} ${i.qty}`)
                                  .join(', ')
                              : '매장 방문'}
                          </b>
                        </span>
                      ) : (
                        <span className="text-gray-400">
                          방문 기록 없음 ({c.source === 'form' ? '간편폼 가입' : '직접 등록'})
                        </span>
                      )}
                      {c.memo && (
                        <span className="text-amber-800 bg-amber-50 px-2 py-0.5 rounded font-semibold">
                          📝 {c.memo}
                        </span>
                      )}
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => handleSelectCustomer(c, true)}
                    className="shrink-0 px-3.5 py-2 rounded-xl bg-purple-50 hover:bg-[#5B21B6] text-[#5B21B6] hover:text-white border border-purple-200 text-xs font-extrabold transition-colors whitespace-nowrap flex items-center gap-1"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                    <span>체크</span>
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* 새 단골 직접 등록 모달 */}
      {isAddModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/40 backdrop-blur-[2px] flex items-center justify-center p-4">
          <div className="bg-white w-full max-w-sm rounded-3xl p-6 shadow-2xl border border-gray-100 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-black text-gray-900 flex items-center gap-2">
                <UserPlus className="w-5 h-5 text-[#5B21B6]" />
                <span>새 단골 직접 등록</span>
              </h3>
              <button
                type="button"
                onClick={() => setIsAddModalOpen(false)}
                className="p-1.5 rounded-full text-gray-400 hover:bg-gray-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleAddManualMember} className="space-y-3">
              <div>
                <label className="block text-xs font-extrabold text-gray-700 mb-1">
                  손님 성함 (또는 호칭)
                </label>
                <input
                  type="text"
                  value={addName}
                  onChange={e => setAddName(e.target.value)}
                  placeholder="예) 김미영 (또는 앞집 사모님)"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-gray-300 text-sm font-bold focus:outline-none focus:border-[#5B21B6]"
                  autoFocus
                />
              </div>

              <div>
                <label className="block text-xs font-extrabold text-gray-700 mb-1">
                  휴대폰 번호 (전체 또는 뒷번호 4자리)
                </label>
                <input
                  type="tel"
                  inputMode="numeric"
                  value={addPhone}
                  onChange={e => setAddPhone(e.target.value)}
                  placeholder="예) 010-1234-5678 또는 5678"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-gray-300 text-sm font-bold focus:outline-none focus:border-[#5B21B6]"
                />
              </div>

              <div>
                <label className="block text-xs font-extrabold text-gray-700 mb-1">
                  비밀 메모 (선택)
                </label>
                <input
                  type="text"
                  value={addMemo}
                  onChange={e => setAddMemo(e.target.value)}
                  placeholder="예) 고기곰탕 2팩 단골"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-gray-300 text-sm font-medium focus:outline-none focus:border-[#5B21B6]"
                />
              </div>

              <div className="flex gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setIsAddModalOpen(false)}
                  className="flex-1 py-2.5 rounded-xl bg-gray-100 hover:bg-gray-200 text-gray-700 text-xs font-extrabold"
                >
                  취소
                </button>
                <button
                  type="submit"
                  disabled={isAddingMember}
                  className="flex-1 py-2.5 rounded-xl bg-[#5B21B6] hover:bg-[#4C1D95] disabled:opacity-60 text-white text-xs font-extrabold"
                >
                  {isAddingMember ? '등록 중...' : '등록하고 바로 체크'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
