"use client";

import { useEffect, useState } from 'react';
import { Package, ShoppingCart, X, Printer, CheckCircle, MessageSquare, User, Calendar, StickyNote } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { getEffectiveAdminStoreId, getLoggedInStore } from '@/lib/storeSession';
import { findMatchedCustomForm, sortFormResponseEntries, parseNumericPrice } from '@/lib/formUtils';

export default function CustomList({ searchQuery = '' }: { searchQuery?: string }) {
  const [responses, setResponses] = useState<any[]>([]);
  const [customForms, setCustomForms] = useState<any[]>([]);
  const [storeDisplayName, setStoreDisplayName] = useState<string>('');
  const [selectedFormFilter, setSelectedFormFilter] = useState<string>('ALL');
  const [selectedResponse, setSelectedResponse] = useState<any>(null);
  const [noticeInputs, setNoticeInputs] = useState<Record<string, string>>({});
  const [savingId, setSavingId] = useState<string | null>(null);
  const [savedFeedbackId, setSavedFeedbackId] = useState<string | null>(null);

  const getResponseFormTitle = (res: any): string => {
    const fromData = String(res?.data?._formTitle || res?.data?.formTitle || '').trim();
    if (fromData) return fromData;
    const matched = findMatchedCustomForm(customForms, res?.form_id, res?.data);
    if (matched?.formTitle) return String(matched.formTitle).trim();
    const rawId = String(res?.form_id || '').trim();
    if (!rawId || rawId.startsWith('custom-')) return '이전 맞춤폼';
    return rawId;
  };

  // 매장에 등록된 커스텀 폼 제목들 + 실제 접수된 폼 제목들을 합쳐 자동 필터 탭 생성
  const formFilterTitles = Array.from(
    new Set(
      [
        ...customForms.map((f: any) => String(f?.formTitle || '').trim()),
        ...responses.map((r: any) => getResponseFormTitle(r))
      ].filter(Boolean)
    )
  );

  const filteredResponses = responses.filter(res => {
    if (selectedFormFilter !== 'ALL' && getResponseFormTitle(res) !== selectedFormFilter) {
      return false;
    }
    if (!searchQuery) return true;
    const q = searchQuery.toLowerCase();
    const dataStr = JSON.stringify(res.data || {}).toLowerCase();
    const titleStr = getResponseFormTitle(res).toLowerCase();
    return dataStr.includes(q) || titleStr.includes(q);
  });

  const [currentPage, setCurrentPage] = useState(1);
  const itemsPerPage = 5;

  useEffect(() => {
    setCurrentPage(1);
  }, [searchQuery, selectedFormFilter]);

  const totalPages = Math.ceil(filteredResponses.length / itemsPerPage);
  const paginatedResponses = filteredResponses.slice((currentPage - 1) * itemsPerPage, currentPage * itemsPerPage);

  useEffect(() => {
    loadData();
  }, []);

  const loadData = async () => {
    let storeId = getEffectiveAdminStoreId();
    let shouldOpenLatest = false;

    if (typeof window !== 'undefined') {
      const isLocalhost =
        window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1';
      if (isLocalhost) {
        const params = new URLSearchParams(window.location.search);
        const previewStore = params.get('previewStore');
        if (previewStore && previewStore.trim()) {
          storeId = previewStore.trim();
        }
        if (params.get('openLatest') === '1') {
          shouldOpenLatest = true;
        }
      }
    }

    const [{ data, error }, { data: storeRow }] = await Promise.all([
      supabase
        .from('ssakdaform_responses')
        .select('*')
        .eq('store_id', storeId)
        .not('form_id', 'in', '("delivery-preset","reservation-preset","order-preset","resume-preset")')
        .order('submitted_at', { ascending: false }),
      supabase
        .from('ssakdaform_stores')
        .select('store_name, custom_forms')
        .eq('store_id', storeId)
        .maybeSingle()
    ]);

    const sessionStore = getLoggedInStore();
    if (storeRow?.store_name) {
      setStoreDisplayName(String(storeRow.store_name));
    } else if (sessionStore?.store_name) {
      setStoreDisplayName(String(sessionStore.store_name));
    }

    if (storeRow && Array.isArray(storeRow.custom_forms)) {
      setCustomForms(storeRow.custom_forms);
    } else if (typeof window !== 'undefined') {
      try {
        const localRaw =
          localStorage.getItem(`ssakdaform_custom_forms_${storeId}`) ||
          localStorage.getItem('ssakdaform_custom_forms');
        if (localRaw) {
          const parsed = JSON.parse(localRaw);
          if (Array.isArray(parsed)) setCustomForms(parsed);
        }
      } catch {}
    }

    if (error) {
      console.error('Load Data Error:', error);
      alert('목록 불러오기 실패: ' + error.message);
    }

    if (data) {
      setResponses(data);
      const initialNotices: Record<string, string> = {};
      data.forEach((item: any) => {
        initialNotices[item.id] = item.data?._customerNotice || '';
      });
      setNoticeInputs(initialNotices);
      if (shouldOpenLatest && data.length > 0) {
        setSelectedResponse(data[0]);
      }
    }
  };

  const saveNoticeAndConfirm = async (res: any) => {
    const noticeText = (noticeInputs[res.id] ?? res.data?._customerNotice ?? '').trim();
    setSavingId(res.id);

    const updatedData = {
      ...(res.data || {}),
      _customerNotice: noticeText,
    };

    const { error } = await supabase
      .from('ssakdaform_responses')
      .update({
        status: '확인완료',
        data: updatedData,
      })
      .eq('id', res.id);

    setSavingId(null);

    if (error) {
      alert('저장 실패: ' + error.message);
      return;
    }

    setResponses(prev =>
      prev.map(item =>
        item.id === res.id ? { ...item, status: '확인완료', data: updatedData } : item
      )
    );
    if (selectedResponse?.id === res.id) {
      setSelectedResponse((prev: any) =>
        prev ? { ...prev, status: '확인완료', data: updatedData } : prev
      );
    }

    setSavedFeedbackId(res.id);
    setTimeout(() => {
      setSavedFeedbackId(prev => (prev === res.id ? null : prev));
    }, 1800);
  };

  const toggleStatus = async (id: string, currentStatus: string) => {
    if (currentStatus === '취소됨') return;
    const newStatus = currentStatus === '확인완료' ? '접수대기' : '확인완료';
    await supabase
      .from('ssakdaform_responses')
      .update({ status: newStatus })
      .eq('id', id);
    loadData();
  };

  const cancelStatus = async (id: string) => {
    if (!window.confirm('정말 취소 처리하시겠습니까?')) return;
    await supabase
      .from('ssakdaform_responses')
      .update({ status: '취소됨' })
      .eq('id', id);
    loadData();
  };

  const deleteItem = async (id: string) => {
    if (!window.confirm('이 내역을 목록에서 완전히 삭제하시겠습니까?\n(삭제 후에는 복구할 수 없습니다)')) return;
    await supabase
      .from('ssakdaform_responses')
      .delete()
      .eq('id', id);
    loadData();
  };

  const escapeHtml = (raw: any): string =>
    String(raw ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');

  const parseDepositDisplay = (rawVal: any): { mainAmount: string; subInfo: string } => {
    const str = String(rawVal || '').trim();
    const match = str.match(/^([^(]+?)\s*\((.+)\)$/);
    if (match) {
      return { mainAmount: match[1].trim(), subInfo: match[2].trim() };
    }
    return { mainAmount: str || '-', subInfo: '' };
  };

  const isZeroQtyValue = (rawVal: any): boolean => {
    const str = String(rawVal || '').trim();
    return /^0\s*(팩|개|병|박스|세트|인분|잔|봉|통)?$/.test(str);
  };

  const partitionOrderSections = (res: any) => {
    const rawData = res?.data || {};
    const matchedForm = findMatchedCustomForm(customForms, res?.form_id, rawData);
    const pricedLabels = new Set<string>(
      (matchedForm?.fields || [])
        .filter((f: any) => parseNumericPrice(f?.unitPrice) > 0)
        .map((f: any) => String(f?.label || '').trim())
        .filter(Boolean)
    );

    const rawEntries = Object.entries(rawData).filter(
      ([k]) => !k.startsWith('_') && k !== 'formTitle'
    );
    const sortedEntries = sortFormResponseEntries(rawEntries, rawData, matchedForm);

    const customerEntries: [string, any][] = [];
    const orderItemEntries: [string, any][] = [];
    const detailEntries: [string, any][] = [];
    const memoEntries: [string, any][] = [];
    let totalDepositEntry: [string, any] | null = null;

    for (const [key, value] of sortedEntries) {
      const k = key.trim();
      if (k === '총 입금 금액' || /총\s*입금|결제\s*금액|총\s*합계/.test(k)) {
        totalDepositEntry = [key, value];
      } else if (/기타\s*요청|요청\s*사항|기타\s*사항|남기실|추가\s*메모|^메모$|^비고$|문의\s*사항/.test(k)) {
        memoEntries.push([key, value]);
      } else if (/이름|성함|고객명|예약자|신청자|주문자|연락처|전화번호|휴대폰|핸드폰|입금자|주소|배송지/.test(k)) {
        customerEntries.push([key, value]);
      } else if (pricedLabels.has(k) || /수량|상품|품목|메뉴|주문\s*내역/.test(k)) {
        orderItemEntries.push([key, value]);
      } else {
        detailEntries.push([key, value]);
      }
    }

    return {
      formTitle: getResponseFormTitle(res),
      customerEntries,
      orderItemEntries,
      totalDepositEntry,
      detailEntries,
      memoEntries,
      customerNotice: String(rawData?._customerNotice || '').trim()
    };
  };

  const openDetails = (res: any) => {
    setSelectedResponse(res);
  };

  const handlePrintBatchList = () => {
    if (filteredResponses.length === 0) {
      alert('인쇄할 접수 내역이 없습니다.');
      return;
    }

    const listTitle =
      selectedFormFilter === 'ALL'
        ? '전체 간편폼 접수 리스트'
        : `${selectedFormFilter} — 접수 리스트`;

    const normalizedRows = filteredResponses.map(res => {
      const sec = partitionOrderSections(res);
      const statusText = res.status || '접수대기';
      const isCancelled = statusText === '취소됨';

      let name = '-';
      let phone = '-';
      let depositor = '';
      let address = '';

      for (const [k, v] of sec.customerEntries) {
        const val = String(v || '').trim();
        if (!val) continue;
        if (name === '-' && /이름|성함|고객명|예약자|신청자|주문자/.test(k)) name = val;
        else if (phone === '-' && /연락처|전화번호|휴대폰|핸드폰/.test(k)) phone = val;
        else if (!depositor && /입금자/.test(k)) depositor = val;
        else if (!address && /주소|배송지/.test(k)) address = val;
      }

      const activeItems: { name: string; display: string; qty: number; unit: string }[] = [];
      for (const [k, v] of sec.orderItemEntries) {
        if (isZeroQtyValue(v)) continue;
        const cleanName = k.replace(/\s*수량\s*$/, '').trim() || k;
        const valStr = String(v || '').trim();
        if (!valStr) continue;
        const qtyMatch = valStr.match(/^(\d+)\s*(팩|개|병|박스|세트|인분|잔|봉|통)?/);
        const qty = qtyMatch ? parseInt(qtyMatch[1], 10) : 0;
        const unit = qtyMatch && qtyMatch[2] ? qtyMatch[2] : '';
        // 리스트 표에서는 "(4,500원)" 부연설명 대신 "육수곰탕 1팩" 처럼 한눈에 읽히게 정리
        const shortQty = valStr.replace(/\s*\([^)]*원[^)]*\)\s*$/, '').trim() || valStr;
        activeItems.push({
          name: cleanName,
          display: `${cleanName} ${shortQty}`,
          qty,
          unit
        });
      }

      const depositParsed = sec.totalDepositEntry
        ? parseDepositDisplay(sec.totalDepositEntry[1])
        : null;
      const depositNumeric = depositParsed
        ? parseNumericPrice(depositParsed.mainAmount)
        : 0;

      let scheduleDate = '';
      let scheduleTime = '';
      const extraDetails: string[] = [];

      for (const [k, v] of sec.detailEntries) {
        const val = String(v || '').trim();
        if (!val) continue;
        if (!scheduleDate && /날짜|일자|픽업일|예약일|방문일/.test(k)) {
          scheduleDate = val;
        } else if (!scheduleTime && /시간/.test(k)) {
          scheduleTime = val;
        } else {
          extraDetails.push(`${k}: ${val}`);
        }
      }
      if (address) extraDetails.unshift(`주소: ${address}`);

      const memoParts: string[] = [];
      for (const [, v] of sec.memoEntries) {
        const val = String(v || '').trim();
        if (val && val !== '-') memoParts.push(val);
      }
      if (sec.customerNotice) {
        memoParts.push(`[전달메모] ${sec.customerNotice}`);
      }

      return {
        id: res.id,
        submittedAt: res.submitted_at,
        submittedDateStr: new Date(res.submitted_at).toLocaleDateString('ko-KR', {
          month: '2-digit',
          day: '2-digit'
        }),
        submittedTimeStr: new Date(res.submitted_at).toLocaleTimeString('ko-KR', {
          hour: '2-digit',
          minute: '2-digit'
        }),
        formTitle: sec.formTitle,
        status: statusText,
        isCancelled,
        name,
        phone,
        depositor,
        activeItems,
        depositAmountStr: depositParsed ? depositParsed.mainAmount : '',
        depositNumeric,
        scheduleDate,
        scheduleTime,
        scheduleCombined: [scheduleDate, scheduleTime].filter(Boolean).join(' '),
        notesCombined: [...extraDetails, ...memoParts].join(' / ')
      };
    });

    const hasFormCol = selectedFormFilter === 'ALL';
    const hasDepositorCol = normalizedRows.some(r => Boolean(r.depositor));
    const hasItemsCol = normalizedRows.some(r => r.activeItems.length > 0);
    const hasDepositCol = normalizedRows.some(r => Boolean(r.depositAmountStr));
    const hasScheduleCol = normalizedRows.some(r => Boolean(r.scheduleCombined));
    const hasNotesCol = normalizedRows.some(r => Boolean(r.notesCombined));
    const isOrderLike = hasItemsCol || hasDepositCol || hasScheduleCol;

    const printWin = window.open('', '_blank', 'width=1060,height=920');
    if (!printWin) {
      alert('팝업 차단을 해제해 주세요.');
      return;
    }

    const printedAtStr = new Date().toLocaleString('ko-KR');
    const serializedRows = JSON.stringify(normalizedRows).replace(/</g, '\\u003c');

    printWin.document.write(`<!DOCTYPE html>
<html lang="ko">
<head>
  <meta charset="UTF-8" />
  <title>${escapeHtml(listTitle)}</title>
  <style>
    @page { size: A4 portrait; margin: 10mm; }
    * { box-sizing: border-box; margin: 0; padding: 0; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
    body {
      font-family: "Pretendard", "Malgun Gothic", "Apple SD Gothic Neo", sans-serif;
      color: #111827;
      background: #F8FAFC;
      padding: 16px;
    }
    @media print {
      body { background: #FFFFFF; padding: 0; }
      .no-print { display: none !important; }
    }
    .toolbar {
      max-width: 980px;
      margin: 0 auto 14px;
      background: #FFFFFF;
      border: 1.5px solid #DDD6FE;
      border-radius: 14px;
      padding: 10px 16px;
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      box-shadow: 0 4px 14px rgba(76, 29, 149, 0.07);
    }
    .tool-group { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
    .btn-sort {
      padding: 6px 12px;
      border-radius: 8px;
      border: 1px solid #CBD5E1;
      background: #FFFFFF;
      font-size: 12px;
      font-weight: 800;
      color: #374151;
      cursor: pointer;
    }
    .btn-sort.active {
      background: #5B21B6;
      color: #FFFFFF;
      border-color: #5B21B6;
    }
    .chk-label {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      font-size: 12px;
      font-weight: 800;
      color: #374151;
      cursor: pointer;
      margin-left: 6px;
    }
    .btn-print {
      padding: 8px 18px;
      border-radius: 10px;
      border: none;
      background: #3B0764;
      color: #FFFFFF;
      font-size: 13px;
      font-weight: 900;
      cursor: pointer;
    }
    .btn-print:hover { background: #4C1D95; }
    .sheet {
      max-width: 980px;
      margin: 0 auto;
      background: #FFFFFF;
      border: 1.5px solid #1E1B4B;
      border-radius: 12px;
      overflow: hidden;
    }
    .header {
      background: linear-gradient(135deg, #3B0764 0%, #4C1D95 60%, #312E81 100%);
      color: #FFFFFF;
      padding: 15px 20px;
      display: flex;
      justify-content: space-between;
      align-items: flex-end;
      gap: 12px;
    }
    .store-name { font-size: 12px; font-weight: 700; color: #DDD6FE; margin-bottom: 3px; }
    .title { font-size: 19px; font-weight: 900; letter-spacing: -0.02em; }
    .printed-at { font-size: 11px; color: #E0E7FF; font-weight: 600; text-align: right; }
    .summary-bar {
      background: #F5F3FF;
      border-bottom: 1.5px solid #DDD6FE;
      padding: 11px 20px;
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 10px 18px;
      font-size: 12.5px;
    }
    .sum-badge {
      font-weight: 900;
      color: #3B0764;
    }
    .sum-items {
      font-weight: 800;
      color: #1F2937;
    }
    .sum-items b {
      color: #5B21B6;
      font-weight: 900;
    }
    .sum-money {
      font-size: 14px;
      font-weight: 900;
      color: #5B21B6;
    }
    table {
      width: 100%;
      border-collapse: collapse;
      font-size: 12px;
    }
    thead th {
      background: #F8FAFC;
      color: #1E293B;
      font-weight: 900;
      text-align: left;
      padding: 9px 10px;
      border-bottom: 1.5px solid #CBD5E1;
      white-space: nowrap;
    }
    tbody tr {
      border-bottom: 1px solid #E2E8F0;
      page-break-inside: avoid;
      break-inside: avoid;
    }
    tbody tr:nth-child(even) { background: #FCFDFE; }
    tbody tr.cancelled {
      opacity: 0.5;
      text-decoration: line-through;
      background: #FEF2F2;
    }
    td {
      padding: 8.5px 10px;
      vertical-align: middle;
      color: #111827;
      line-height: 1.38;
    }
    .col-no { width: 34px; text-align: center; font-weight: 800; color: #64748B; }
    .name-main { font-weight: 900; font-size: 13px; color: #111827; }
    .phone-sub { font-weight: 700; font-size: 11.5px; color: #4338CA; margin-top: 1px; white-space: nowrap; }
    .depositor-tag {
      display: inline-block;
      margin-top: 2px;
      padding: 1px 6px;
      border-radius: 4px;
      background: #F3E8FF;
      color: #5B21B6;
      font-size: 10.5px;
      font-weight: 800;
    }
    .item-line { font-weight: 800; color: #1E1B4B; font-size: 12.5px; }
    .money-cell { font-weight: 900; color: #5B21B6; font-size: 13px; white-space: nowrap; }
    .sched-date { font-weight: 900; color: #0F766E; font-size: 12.5px; white-space: nowrap; }
    .sched-time { font-weight: 800; color: #115E59; font-size: 11.5px; }
    .notes-cell { font-size: 11.5px; font-weight: 600; color: #374151; max-width: 210px; word-break: break-word; }
    .chk-cell { white-space: nowrap; font-size: 11.5px; font-weight: 800; color: #334155; }
    .sq {
      display: inline-block;
      width: 12px;
      height: 12px;
      border: 1.6px solid #475569;
      border-radius: 2px;
      vertical-align: -2px;
      margin-right: 3px;
      background: #FFFFFF;
    }
  </style>
</head>
<body>
  <div class="toolbar no-print">
    <div class="tool-group">
      <button type="button" id="btnSortSubmitted" class="btn-sort active">접수시간순</button>
      ${hasScheduleCol ? '<button type="button" id="btnSortSchedule" class="btn-sort">픽업·예약 날짜순</button>' : ''}
      <label class="chk-label">
        <input type="checkbox" id="chkHideCancelled" checked />
        취소된 내역 제외
      </label>
    </div>
    <button type="button" class="btn-print" onclick="window.print()">🖨️ 바로 인쇄 / PDF 저장</button>
  </div>

  <div class="sheet">
    <div class="header">
      <div>
        ${storeDisplayName ? `<div class="store-name">${escapeHtml(storeDisplayName)}</div>` : ''}
        <div class="title">${escapeHtml(listTitle)}</div>
      </div>
      <div class="printed-at">출력일시: ${escapeHtml(printedAtStr)}</div>
    </div>

    <div id="summaryBar" class="summary-bar"></div>

    <table>
      <thead>
        <tr>
          <th class="col-no">No</th>
          ${!isOrderLike ? '<th>접수일시</th>' : ''}
          ${hasFormCol ? '<th>폼 구분</th>' : ''}
          <th>이름 · 연락처${hasDepositorCol ? ' (입금자)' : ''}</th>
          ${hasItemsCol ? '<th>주문 품목 · 수량</th>' : ''}
          ${hasDepositCol ? '<th>입금 금액</th>' : ''}
          ${hasScheduleCol ? '<th>픽업 · 예약 일시</th>' : ''}
          ${hasNotesCol ? '<th>요청사항 · 메모</th>' : ''}
          <th>확인 체크</th>
        </tr>
      </thead>
      <tbody id="tableBody"></tbody>
    </table>
  </div>

  <script>
    const RAW_ROWS = ${serializedRows};
    const CONFIG = {
      hasFormCol: ${hasFormCol},
      hasDepositorCol: ${hasDepositorCol},
      hasItemsCol: ${hasItemsCol},
      hasDepositCol: ${hasDepositCol},
      hasScheduleCol: ${hasScheduleCol},
      hasNotesCol: ${hasNotesCol},
      isOrderLike: ${isOrderLike}
    };

    let sortMode = ${hasScheduleCol ? "'schedule'" : "'submitted'"};
    let hideCancelled = true;

    function esc(s) {
      return String(s == null ? '' : s)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
    }

    function render() {
      const btnSub = document.getElementById('btnSortSubmitted');
      const btnSch = document.getElementById('btnSortSchedule');
      if (btnSub) btnSub.className = 'btn-sort' + (sortMode === 'submitted' ? ' active' : '');
      if (btnSch) btnSch.className = 'btn-sort' + (sortMode === 'schedule' ? ' active' : '');

      let rows = RAW_ROWS.filter(r => !(hideCancelled && r.isCancelled));

      if (sortMode === 'schedule') {
        rows = rows.slice().sort((a, b) => {
          const da = (a.scheduleDate || '9999-99-99') + ' ' + (a.scheduleTime || '');
          const db = (b.scheduleDate || '9999-99-99') + ' ' + (b.scheduleTime || '');
          return da.localeCompare(db, 'ko');
        });
      }

      // 집계 계산 (취소건 제외)
      const validRows = rows.filter(r => !r.isCancelled);
      const itemMap = {};
      let totalMoney = 0;

      validRows.forEach(r => {
        totalMoney += r.depositNumeric || 0;
        (r.activeItems || []).forEach(it => {
          if (!itemMap[it.name]) itemMap[it.name] = { qty: 0, unit: it.unit || '' };
          itemMap[it.name].qty += it.qty || 0;
          if (!itemMap[it.name].unit && it.unit) itemMap[it.name].unit = it.unit;
        });
      });

      const itemSummaryParts = Object.keys(itemMap).map(name => {
        const info = itemMap[name];
        return info.qty > 0
          ? esc(name) + ' <b>총 ' + info.qty + esc(info.unit || '개') + '</b>'
          : esc(name);
      });

      let summaryHtml = '<span class="sum-badge">총 ' + validRows.length + '건</span>';
      if (itemSummaryParts.length > 0) {
        summaryHtml += '<span class="sum-items">품목별 총 수량 : ' + itemSummaryParts.join(' &nbsp;·&nbsp; ') + '</span>';
      }
      if (totalMoney > 0) {
        summaryHtml += '<span class="sum-money">입금 합계 : ' + totalMoney.toLocaleString('ko-KR') + '원</span>';
      }
      document.getElementById('summaryBar').innerHTML = summaryHtml;

      if (rows.length === 0) {
        document.getElementById('tableBody').innerHTML =
          '<tr><td colspan="9" style="text-align:center;padding:28px;color:#6B7280;font-weight:700;">표시할 접수 내역이 없습니다.</td></tr>';
        return;
      }

      const bodyHtml = rows.map((r, idx) => {
        const depDiff = r.depositor && r.depositor !== r.name;
        const depositorBadge = r.depositor
          ? '<div class="depositor-tag">입금자: ' + esc(r.depositor) + '</div>'
          : '';
        const itemsHtml = (r.activeItems || []).length > 0
          ? r.activeItems.map(it => '<div class="item-line">' + esc(it.display) + '</div>').join('')
          : '-';
        const schedHtml = r.scheduleDate || r.scheduleTime
          ? '<div class="sched-date">' + esc(r.scheduleDate || '-') + '</div>' +
            (r.scheduleTime ? '<div class="sched-time">' + esc(r.scheduleTime) + '</div>' : '')
          : '-';
        const chkHtml = r.isCancelled
          ? '취소됨'
          : CONFIG.isOrderLike
            ? '<span class="sq"></span>입금 &nbsp;<span class="sq"></span>전달'
            : '<span class="sq"></span>확인 (' + esc(r.status) + ')';

        return '<tr class="' + (r.isCancelled ? 'cancelled' : '') + '">' +
          '<td class="col-no">' + (idx + 1) + '</td>' +
          (!CONFIG.isOrderLike
            ? '<td style="white-space:nowrap;font-weight:700;">' + esc(r.submittedDateStr) + ' <span style="color:#4F46E5;">' + esc(r.submittedTimeStr) + '</span></td>'
            : '') +
          (CONFIG.hasFormCol ? '<td style="font-weight:800;color:#4C1D95;">' + esc(r.formTitle) + '</td>' : '') +
          '<td><div class="name-main">' + esc(r.name) + '</div><div class="phone-sub">' + esc(r.phone) + '</div>' + depositorBadge + '</td>' +
          (CONFIG.hasItemsCol ? '<td>' + itemsHtml + '</td>' : '') +
          (CONFIG.hasDepositCol ? '<td class="money-cell">' + esc(r.depositAmountStr || '-') + '</td>' : '') +
          (CONFIG.hasScheduleCol ? '<td>' + schedHtml + '</td>' : '') +
          (CONFIG.hasNotesCol ? '<td class="notes-cell">' + esc(r.notesCombined || '-') + '</td>' : '') +
          '<td class="chk-cell">' + chkHtml + '</td>' +
        '</tr>';
      }).join('');

      document.getElementById('tableBody').innerHTML = bodyHtml;
    }

    const btnSubEl = document.getElementById('btnSortSubmitted');
    const btnSchEl = document.getElementById('btnSortSchedule');
    const chkHideEl = document.getElementById('chkHideCancelled');
    if (btnSubEl) btnSubEl.onclick = function() { sortMode = 'submitted'; render(); };
    if (btnSchEl) btnSchEl.onclick = function() { sortMode = 'schedule'; render(); };
    if (chkHideEl) chkHideEl.onchange = function(e) { hideCancelled = e.target.checked; render(); };

    render();
  </script>
</body>
</html>`);
    printWin.document.close();
  };

  const handlePrint = () => {
    if (!selectedResponse) {
      window.print();
      return;
    }

    const sections = partitionOrderSections(selectedResponse);
    const statusText = selectedResponse.status || '접수대기';
    const submittedStr = new Date(selectedResponse.submitted_at).toLocaleString('ko-KR');
    const depositParsed = sections.totalDepositEntry
      ? parseDepositDisplay(sections.totalDepositEntry[1])
      : null;

    const printWin = window.open('', '_blank', 'width=860,height=1020');
    if (!printWin) {
      window.print();
      return;
    }

    const statusBadgeStyle =
      statusText === '취소됨'
        ? 'background:#FEF2F2;color:#B91C1C;border:1px solid #FECACA;'
        : statusText === '확인완료' || statusText === '완료'
          ? 'background:#ECFDF5;color:#047857;border:1px solid #A7F3D0;'
          : 'background:#FFFBEB;color:#B45309;border:1px solid #FDE68A;';

    const customerHtml = sections.customerEntries.length
      ? `<div class="section">
          <div class="section-head"><span class="dot dot-indigo"></span>고객 및 입금자 정보</div>
          <div class="grid-3">
            ${sections.customerEntries
              .map(([k, v]) => {
                const isWide = /주소|배송지/.test(k) || String(v || '').length > 26;
                return `<div class="cell ${isWide ? 'span-all' : ''}">
                  <div class="label">${escapeHtml(k)}</div>
                  <div class="val val-strong">${escapeHtml(v || '-')}</div>
                </div>`;
              })
              .join('')}
          </div>
        </div>`
      : '';

    const hasOrderBlock = sections.orderItemEntries.length > 0 || Boolean(sections.totalDepositEntry);
    const orderHtml = hasOrderBlock
      ? `<div class="section section-order">
          <div class="section-head"><span class="dot dot-purple"></span>주문 내역 및 결제 금액</div>
          ${
            sections.orderItemEntries.length > 0
              ? `<table class="order-table">
                  <thead>
                    <tr>
                      <th>주문 항목</th>
                      <th style="text-align:right;">수량 · 금액</th>
                    </tr>
                  </thead>
                  <tbody>
                    ${sections.orderItemEntries
                      .map(([k, v]) => {
                        const zero = isZeroQtyValue(v);
                        const cleanName = k.replace(/\s*수량\s*$/, '').trim() || k;
                        return `<tr class="${zero ? 'row-zero' : 'row-active'}">
                          <td class="item-name">${escapeHtml(cleanName)}</td>
                          <td class="item-qty">${escapeHtml(v || '-')}</td>
                        </tr>`;
                      })
                      .join('')}
                  </tbody>
                </table>`
              : ''
          }
          ${
            depositParsed && sections.totalDepositEntry
              ? `<div class="total-bar">
                  <div>
                    <div class="total-title">${escapeHtml(sections.totalDepositEntry[0])}</div>
                    ${depositParsed.subInfo ? `<div class="total-sub">${escapeHtml(depositParsed.subInfo)}</div>` : ''}
                  </div>
                  <div class="total-amount">${escapeHtml(depositParsed.mainAmount)}</div>
                </div>`
              : ''
          }
        </div>`
      : '';

    const detailHtml = sections.detailEntries.length
      ? `<div class="section">
          <div class="section-head"><span class="dot dot-teal"></span>일정 및 신청 상세</div>
          <div class="grid-2">
            ${sections.detailEntries
              .map(([k, v]) => {
                const isWide = String(v || '').length > 28;
                const isDateOrTime = /날짜|시간|픽업|예약/.test(k);
                return `<div class="cell ${isWide ? 'span-2' : ''}">
                  <div class="label">${escapeHtml(k)}</div>
                  <div class="val ${isDateOrTime ? 'val-accent' : ''}">${escapeHtml(v || '-')}</div>
                </div>`;
              })
              .join('')}
          </div>
        </div>`
      : '';

    const memoHtml =
      sections.memoEntries.length > 0 || sections.customerNotice
        ? `<div class="section section-memo">
            <div class="section-head"><span class="dot dot-amber"></span>기타 요청사항 및 전달 메모</div>
            ${sections.memoEntries
              .map(
                ([k, v]) => `<div class="memo-box">
                  <div class="label">${escapeHtml(k)}</div>
                  <div class="memo-text">${escapeHtml(v || '-')}</div>
                </div>`
              )
              .join('')}
            ${
              sections.customerNotice
                ? `<div class="notice-box">
                    <div class="label" style="color:#4C1D95;">매장 전달 안내메모</div>
                    <div class="memo-text">${escapeHtml(sections.customerNotice)}</div>
                  </div>`
                : ''
            }
          </div>`
        : '';

    printWin.document.write(`<!DOCTYPE html>
<html lang="ko">
<head>
  <meta charset="UTF-8" />
  <title>${escapeHtml(sections.formTitle)} - 주문·접수 내역서</title>
  <style>
    @page { size: A4 portrait; margin: 12mm; }
    * { box-sizing: border-box; margin: 0; padding: 0; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
    body {
      font-family: "Pretendard", "Malgun Gothic", "Apple SD Gothic Neo", sans-serif;
      color: #111827;
      background: #FFFFFF;
      padding: 4mm;
    }
    .sheet {
      border: 2px solid #312E81;
      border-radius: 16px;
      overflow: hidden;
    }
    .header {
      background: linear-gradient(135deg, #3B0764 0%, #4C1D95 55%, #312E81 100%);
      color: #FFFFFF;
      padding: 18px 22px;
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      gap: 16px;
    }
    .store-tag {
      font-size: 12px;
      font-weight: 700;
      color: #DDD6FE;
      letter-spacing: -0.01em;
      margin-bottom: 4px;
    }
    .doc-title {
      font-size: 21px;
      font-weight: 900;
      letter-spacing: -0.03em;
      line-height: 1.25;
    }
    .meta-right {
      text-align: right;
      flex-shrink: 0;
    }
    .status-pill {
      display: inline-block;
      padding: 4px 11px;
      border-radius: 999px;
      font-size: 12px;
      font-weight: 800;
      ${statusBadgeStyle}
    }
    .submitted-at {
      font-size: 11.5px;
      color: #E0E7FF;
      margin-top: 6px;
      font-weight: 600;
    }
    .check-strip {
      background: #F8FAFC;
      border-bottom: 1.5px solid #E2E8F0;
      padding: 10px 22px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      font-size: 12.5px;
      font-weight: 800;
      color: #334155;
    }
    .check-items {
      display: flex;
      gap: 22px;
    }
    .chk {
      display: inline-flex;
      align-items: center;
      gap: 6px;
    }
    .box {
      width: 14px;
      height: 14px;
      border: 1.8px solid #475569;
      border-radius: 3px;
      display: inline-block;
      background: #FFFFFF;
    }
    .body {
      padding: 18px 22px 20px;
      display: flex;
      flex-direction: column;
      gap: 14px;
    }
    .section {
      border: 1.5px solid #E5E7EB;
      border-radius: 12px;
      padding: 14px 16px;
      background: #FFFFFF;
    }
    .section-order {
      border-color: #C4B5FD;
      background: #FDFCFE;
    }
    .section-memo {
      border-color: #FDE68A;
      background: #FFFDF7;
    }
    .section-head {
      font-size: 13px;
      font-weight: 900;
      color: #1F2937;
      padding-bottom: 9px;
      margin-bottom: 11px;
      border-bottom: 1px solid #E5E7EB;
      display: flex;
      align-items: center;
      gap: 7px;
    }
    .dot { width: 8px; height: 8px; border-radius: 999px; display: inline-block; }
    .dot-indigo { background: #4F46E5; }
    .dot-purple { background: #7C3AED; }
    .dot-teal { background: #0D9488; }
    .dot-amber { background: #D97706; }
    .grid-3 {
      display: grid;
      grid-template-columns: repeat(3, minmax(0, 1fr));
      gap: 12px 16px;
    }
    .grid-2 {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 12px 18px;
    }
    .span-all { grid-column: 1 / -1; }
    .span-2 { grid-column: 1 / -1; }
    .label {
      font-size: 11.5px;
      font-weight: 800;
      color: #374151;
      margin-bottom: 3px;
    }
    .val {
      font-size: 14px;
      font-weight: 700;
      color: #111827;
      line-height: 1.4;
      white-space: pre-wrap;
      word-break: break-word;
    }
    .val-strong {
      font-size: 15.5px;
      font-weight: 900;
    }
    .val-accent {
      font-size: 15.5px;
      font-weight: 900;
      color: #3B0764;
    }
    .order-table {
      width: 100%;
      border-collapse: collapse;
      margin-bottom: 10px;
    }
    .order-table th {
      font-size: 11px;
      font-weight: 800;
      color: #6B7280;
      text-align: left;
      padding: 6px 10px;
      background: #F5F3FF;
      border-radius: 6px;
    }
    .order-table td {
      padding: 9px 10px;
      border-bottom: 1px dashed #E5E7EB;
      font-size: 14px;
    }
    .row-active .item-name { font-weight: 800; color: #111827; }
    .row-active .item-qty { text-align: right; font-weight: 900; color: #4C1D95; font-size: 15px; }
    .row-zero .item-name { font-weight: 600; color: #9CA3AF; }
    .row-zero .item-qty { text-align: right; font-weight: 600; color: #9CA3AF; }
    .total-bar {
      margin-top: 6px;
      padding: 13px 16px;
      border-radius: 10px;
      background: linear-gradient(90deg, #F5F3FF 0%, #FEF3C7 100%);
      border: 1.5px solid #C4B5FD;
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 12px;
    }
    .total-title { font-size: 13.5px; font-weight: 900; color: #3B0764; }
    .total-sub { font-size: 11.5px; font-weight: 700; color: #6D28D9; margin-top: 2px; }
    .total-amount { font-size: 22px; font-weight: 900; color: #5B21B6; letter-spacing: -0.02em; }
    .memo-box { padding: 4px 0; }
    .notice-box {
      margin-top: 8px;
      padding-top: 8px;
      border-top: 1px dashed #FCD34D;
    }
    .memo-text {
      font-size: 13.5px;
      font-weight: 700;
      color: #1F2937;
      white-space: pre-wrap;
      line-height: 1.5;
    }
    .hand-note {
      border: 1px dashed #CBD5E1;
      border-radius: 10px;
      padding: 10px 14px;
      height: 54px;
      font-size: 11px;
      font-weight: 700;
      color: #94A3B8;
    }
  </style>
</head>
<body>
  <div class="sheet">
    <div class="header">
      <div>
        ${storeDisplayName ? `<div class="store-tag">${escapeHtml(storeDisplayName)}</div>` : ''}
        <div class="doc-title">${escapeHtml(sections.formTitle)}</div>
      </div>
      <div class="meta-right">
        <span class="status-pill">${escapeHtml(statusText)}</span>
        <div class="submitted-at">접수일시: ${escapeHtml(submittedStr)}</div>
      </div>
    </div>
    <div class="check-strip">
      <span>매장 확인 체크</span>
      <div class="check-items">
        <span class="chk"><span class="box"></span>입금 확인</span>
        <span class="chk"><span class="box"></span>상품 준비·포장</span>
        <span class="chk"><span class="box"></span>픽업 / 전달 완료</span>
      </div>
    </div>
    <div class="body">
      ${customerHtml}
      ${orderHtml}
      ${detailHtml}
      ${memoHtml}
      <div class="hand-note">매장 확인 메모 :</div>
    </div>
  </div>
  <script>
    window.onload = function() {
      setTimeout(function() {
        window.focus();
        window.print();
      }, 180);
    };
  </script>
</body>
</html>`);
    printWin.document.close();
  };

  return (
    <div className="max-w-6xl mx-auto pb-12 print:pb-0">
      <div className="mb-4 flex flex-col md:flex-row md:items-end justify-between gap-3 no-print">
        <div>
          <h1 className="text-[19px] md:text-xl font-bold text-gray-900 mb-1">간편폼접수</h1>
          <p className="text-[13px] text-gray-500">고객들이 제출한 간편폼(설문/주문) 리스트입니다. 안내메모를 입력하고 완료를 누르면 고객 조회 화면에 바로 전달됩니다.</p>
        </div>
        <button
          type="button"
          onClick={handlePrintBatchList}
          disabled={filteredResponses.length === 0}
          className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-[#3B0764] hover:bg-[#4C1D95] disabled:opacity-40 disabled:cursor-not-allowed text-white text-[13px] font-extrabold shadow-sm active:scale-95 transition-all shrink-0 self-start md:self-auto"
        >
          <Printer className="w-4 h-4" />
          <span>
            {selectedFormFilter === 'ALL'
              ? `전체 리스트 인쇄 (${filteredResponses.length}건)`
              : `'${selectedFormFilter}' 리스트 인쇄 (${filteredResponses.length}건)`}
          </span>
        </button>
      </div>

      {/* 폼별 자동 필터 탭 (사장님이 만든 폼 제목들이 자동으로 표시됨) */}
      {formFilterTitles.length > 0 && (
        <div className="mb-4 flex items-center gap-2 flex-wrap no-print">
          <button
            type="button"
            onClick={() => setSelectedFormFilter('ALL')}
            className={`px-3.5 py-1.5 rounded-full text-xs font-extrabold transition-all border ${
              selectedFormFilter === 'ALL'
                ? 'bg-[#5B21B6] text-white border-[#5B21B6] shadow-xs'
                : 'bg-white text-gray-700 border-gray-200 hover:bg-purple-50 hover:border-purple-200'
            }`}
          >
            전체 폼 ({responses.length})
          </button>
          {formFilterTitles.map((fTitle) => {
            const count = responses.filter((r) => getResponseFormTitle(r) === fTitle).length;
            const isSelected = selectedFormFilter === fTitle;
            return (
              <button
                key={fTitle}
                type="button"
                onClick={() => setSelectedFormFilter(fTitle)}
                className={`px-3.5 py-1.5 rounded-full text-xs font-extrabold transition-all border ${
                  isSelected
                    ? 'bg-[#5B21B6] text-white border-[#5B21B6] shadow-xs'
                    : 'bg-purple-50/70 text-[#4C1D95] border-purple-200 hover:bg-purple-100/70'
                }`}
              >
                {fTitle} ({count})
              </button>
            );
          })}
        </div>
      )}

      {/* 리스트 테이블 */}
      <div className="bg-white rounded-xl border border-gray-200 shadow-sm overflow-hidden flex flex-col min-h-[500px] no-print">
        <div className="overflow-x-auto flex-1">
          <table className="w-full text-left border-collapse min-w-max">
            <thead className="bg-indigo-50/70 border-b border-indigo-100">
              <tr>
                <th className="px-4 py-3 text-left text-[13px] font-bold text-indigo-900">접수일시</th>
                <th className="px-4 py-3 text-left text-[13px] font-bold text-indigo-900">폼 구분</th>
                <th className="px-4 py-3 text-left text-[13px] font-bold text-indigo-900">이름</th>
                <th className="px-4 py-3 text-left text-[13px] font-bold text-indigo-900">연락처</th>
                <th className="px-4 py-3 text-left text-[13px] font-bold text-indigo-900 min-w-[330px]">접수상태 (고객 전달 안내메모)</th>
                <th className="px-4 py-3 text-right text-[13px] font-bold text-indigo-900">관리</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {paginatedResponses.length > 0 ? (
                paginatedResponses.map((res) => {
                  const data = res.data || {};
                  const formTitleLabel = getResponseFormTitle(res);
                  
                  let customerName = '-';
                  let customerPhone = '-';
                  const dataEntries = Object.entries(res.data || {}).filter(([k]) => !k.startsWith('_'));
                  for (const [k, v] of dataEntries) {
                    if (customerName === '-' && /이름|성함|고객명|예약자|신청자|주문자/.test(k) && String(v || '').trim()) {
                      customerName = String(v).trim();
                    }
                    if (customerPhone === '-' && /연락처|전화번호|휴대폰|핸드폰/.test(k) && String(v || '').trim()) {
                      customerPhone = String(v).trim();
                    }
                  }
                  if (customerName === '-') {
                    const depositorEntry = dataEntries.find(([k, v]) => k.includes('입금자') && String(v || '').trim());
                    if (depositorEntry) customerName = String(depositorEntry[1]).trim();
                  }
                  if (customerName === '-' && dataEntries.length > 0) {
                    if (dataEntries[0][0] !== 'formTitle') customerName = String(dataEntries[0][1]);
                  }

                  const isCompleted = res.status === '확인완료';
                  const isCancelled = res.status === '취소됨';

                  return (
                    <tr key={res.id} className="hover:bg-gray-50 transition-colors group">
                      <td className="px-4 py-3 align-middle">
                        <div className="font-semibold text-gray-900 text-[13px]">
                          {new Date(res.submitted_at).toLocaleDateString('ko-KR')}
                        </div>
                        <div className="text-[12.5px] font-semibold text-indigo-600 mt-0.5">
                          {new Date(res.submitted_at).toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit' })}
                        </div>
                      </td>
                      <td className="px-4 py-3 align-middle">
                        <span className="inline-flex items-center px-2.5 py-1 rounded-lg bg-purple-50 text-[#5B21B6] border border-purple-200 text-xs font-extrabold">
                          {formTitleLabel}
                        </span>
                      </td>
                      <td className="px-4 py-3 align-middle">
                        <div className="font-bold text-gray-900 text-[13px]">{customerName}</div>
                      </td>
                      <td className="px-4 py-3 align-middle">
                        <div className="text-[12.5px] font-semibold text-indigo-600">{customerPhone}</div>
                      </td>
                      <td className="px-4 py-3 align-middle">
                        <div className="flex flex-col gap-1.5 max-w-[360px]">
                          <div className="flex items-center gap-2">
                            <button
                              onClick={() => toggleStatus(res.id, res.status)}
                              className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-bold border transition-colors ${
                                isCancelled
                                  ? 'bg-red-50 text-red-700 border-red-200 hover:bg-red-100'
                                  : isCompleted
                                    ? 'bg-emerald-50 text-emerald-700 border-emerald-200 hover:bg-emerald-100'
                                    : 'bg-yellow-50 text-yellow-700 border-yellow-200 hover:bg-yellow-100'
                              }`}
                              title={isCancelled ? '취소된 내역입니다' : '클릭하여 상태를 변경할 수 있습니다'}
                            >
                              {isCancelled ? <X className="w-3 h-3 mr-1" /> : isCompleted ? <CheckCircle className="w-3 h-3 mr-1" /> : null}
                              {isCancelled ? '취소됨' : isCompleted ? '확인완료' : '접수대기'}
                            </button>
                            {data._customerNotice && (
                              <span className="text-[11px] font-bold text-indigo-700 bg-indigo-50 px-2 py-0.5 rounded-md border border-indigo-100 truncate max-w-[210px]" title={data._customerNotice}>
                                안내: {data._customerNotice}
                              </span>
                            )}
                          </div>

                          {!isCancelled && (
                            <div className="flex items-center gap-1.5">
                              <input
                                key={`${res.id}-${data._customerNotice || ''}`}
                                type="text"
                                defaultValue={data._customerNotice || ''}
                                onChange={(e) =>
                                  setNoticeInputs(prev => ({ ...prev, [res.id]: e.target.value }))
                                }
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') {
                                    e.preventDefault();
                                    saveNoticeAndConfirm(res);
                                  }
                                }}
                                placeholder="고객 전달 메모 (예: 접수 확인 완료, 안내사항 등)"
                                className="flex-1 min-w-[210px] px-2.5 py-1.5 text-[12px] font-medium text-gray-800 bg-gray-50 border border-gray-200 rounded-lg focus:bg-white focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100 outline-none transition-all placeholder:text-gray-400"
                              />
                              <button
                                onClick={() => saveNoticeAndConfirm(res)}
                                disabled={savingId === res.id}
                                className={`px-3 py-1.5 rounded-lg text-[12px] font-bold transition-all active:scale-95 shrink-0 shadow-sm ${
                                  savedFeedbackId === res.id
                                    ? 'bg-emerald-600 text-white'
                                    : 'bg-indigo-600 hover:bg-indigo-700 text-white'
                                } disabled:opacity-50`}
                              >
                                {savingId === res.id ? '저장중' : savedFeedbackId === res.id ? '✓ 완료됨' : '완료'}
                              </button>
                            </div>
                          )}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-right align-middle">
                        <div className="flex items-center justify-end gap-1.5 sm:gap-2">
                          <button 
                            onClick={() => openDetails(res)}
                            className="inline-flex items-center px-3 py-1.5 bg-white border border-gray-300 rounded-lg text-[12px] font-bold text-gray-700 hover:bg-gray-50 active:scale-95 transition-all shadow-sm"
                          >
                            상세 내용
                          </button>
                          {res.status !== '취소됨' && (
                            <button 
                              onClick={() => cancelStatus(res.id)} 
                              className="inline-flex items-center px-2.5 py-1.5 bg-amber-50 text-amber-700 border border-amber-200/80 hover:bg-amber-100 rounded-lg text-[12px] font-bold transition-all"
                            >
                              주문 취소
                            </button>
                          )}
                          <button 
                            onClick={() => deleteItem(res.id)} 
                            className="inline-flex items-center px-2.5 py-1.5 bg-red-50 text-red-600 border border-red-100 hover:bg-red-100 hover:text-red-700 rounded-lg text-[12px] font-bold transition-all"
                          >
                            삭제
                          </button>
                        </div>
                      </td>
                    </tr>
                  )
                })
              ) : (
                <tr>
                  <td colSpan={6} className="px-6 py-12 text-center">
                    <Package className="w-12 h-12 text-gray-300 mx-auto mb-3" />
                    <h3 className="text-gray-900 font-medium text-lg">아직 접수된 맞춤 주문이 없습니다</h3>
                    <p className="text-gray-500 mt-1 text-sm">고객에게 통합 링크를 전달하여 접수를 받아보세요.</p>
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        
      </div>
      {/* Pagination Controls */}
      {totalPages > 1 && (
        <div className="flex items-center justify-center gap-2 py-4 bg-gray-50/50 border-t border-gray-100">
          <button 
            onClick={() => setCurrentPage(p => Math.max(1, p - 1))}
            disabled={currentPage === 1}
            className="w-8 h-8 flex items-center justify-center rounded-md border border-gray-200 bg-white text-gray-500 hover:bg-gray-50 disabled:opacity-50 disabled:cursor-not-allowed"
          >
            &lt;
          </button>
          
          <div className="flex items-center gap-1">
            {Array.from({ length: totalPages }, (_, i) => i + 1).map(pageNum => (
              <button
                key={pageNum}
                onClick={() => setCurrentPage(pageNum)}
                className={`w-8 h-8 flex items-center justify-center rounded-md text-[13px] font-bold transition-colors ${
                  currentPage === pageNum 
                    ? 'bg-indigo-600 text-white shadow-sm' 
                    : 'text-gray-600 hover:bg-gray-100'
                }`}
              >
                {pageNum}
              </button>
            ))}
          </div>

          <button 
            onClick={() => setCurrentPage(p => Math.min(totalPages, p + 1))}
            disabled={currentPage === totalPages}
            className="w-8 h-8 flex items-center justify-center rounded-md border border-gray-200 bg-white text-gray-500 hover:bg-gray-50 disabled:opacity-50 disabled:cursor-not-allowed"
          >
            &gt;
          </button>
        </div>
      )}
      </div>

      {/* 주문서 스타일 상세 모달 */}
      {selectedResponse && (() => {
        const sections = partitionOrderSections(selectedResponse);
        const statusText = selectedResponse.status || '접수대기';
        const isDoneStatus = statusText === '확인완료' || statusText === '완료';
        const isCancelledStatus = statusText === '취소됨';
        const hasOrderBlock = sections.orderItemEntries.length > 0 || Boolean(sections.totalDepositEntry);
        const depositParsed = sections.totalDepositEntry
          ? parseDepositDisplay(sections.totalDepositEntry[1])
          : null;

        return (
          <div className="fixed inset-0 bg-gray-900/45 backdrop-blur-sm z-[100] flex items-center justify-center p-3 sm:p-4 print-modal-root">
            <div className="bg-white rounded-[22px] w-full max-w-2xl max-h-[94vh] flex flex-col shadow-2xl overflow-hidden ring-1 ring-black/5 print-modal-card">
              {/* 상단 주문서 헤더 */}
              <div className="px-5 py-4 flex items-center justify-between bg-gradient-to-r from-[#3B0764] via-[#4C1D95] to-[#312E81] text-white shadow-sm">
                <div className="min-w-0">
                  <div className="flex items-center gap-2 mb-0.5">
                    <span className="px-2 py-0.5 rounded-md bg-white/15 border border-white/20 text-[11px] font-extrabold text-purple-100">
                      주문 · 접수 상세서
                    </span>
                    {storeDisplayName && (
                      <span className="text-[11.5px] font-semibold text-purple-200 truncate">
                        {storeDisplayName}
                      </span>
                    )}
                  </div>
                  <h2 className="text-[17px] sm:text-[18.5px] font-black tracking-tight truncate">
                    {sections.formTitle}
                  </h2>
                </div>
                <button
                  onClick={() => setSelectedResponse(null)}
                  className="p-1.5 text-white/75 hover:text-white hover:bg-white/10 rounded-full transition-colors no-print shrink-0"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              {/* 본문 영역 */}
              <div className="p-4 sm:p-5 overflow-y-auto print-area bg-[#F6F7FB] flex-1 min-h-0 space-y-3.5">
                {/* 접수 일시 & 상태 요약 바 */}
                <div className="bg-white rounded-2xl px-4 py-3 border border-gray-200/90 shadow-xs flex flex-wrap justify-between items-center gap-2">
                  <div>
                    <p className="text-[11.5px] font-extrabold text-gray-600 mb-0.5">접수 일시</p>
                    <p className="text-[13.5px] font-extrabold text-gray-900">
                      {new Date(selectedResponse.submitted_at).toLocaleString('ko-KR')}
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="text-[11.5px] font-extrabold text-gray-600 mb-0.5">접수 상태</p>
                    <span
                      className={`inline-flex items-center gap-1 px-3 py-1 rounded-full text-xs font-extrabold border ${
                        isCancelledStatus
                          ? 'bg-red-50 text-red-700 border-red-200'
                          : isDoneStatus
                            ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                            : 'bg-amber-50 text-amber-700 border-amber-200'
                      }`}
                    >
                      {isDoneStatus && <CheckCircle className="w-3.5 h-3.5" />}
                      {statusText}
                    </span>
                  </div>
                </div>

                {/* 1. 고객 및 입금자 정보 */}
                {sections.customerEntries.length > 0 && (
                  <div className="bg-white rounded-2xl border border-indigo-200/90 shadow-xs overflow-hidden">
                    <div className="px-4 py-2.5 bg-indigo-50/70 border-b border-indigo-100 flex items-center gap-2">
                      <User className="w-4 h-4 text-indigo-600" />
                      <h3 className="text-[13px] font-extrabold text-indigo-950">고객 및 입금자 정보</h3>
                    </div>
                    <div className="p-4 grid grid-cols-2 sm:grid-cols-3 gap-y-3.5 gap-x-4">
                      {sections.customerEntries.map(([key, value]) => {
                        const isWide = /주소|배송지/.test(key) || String(value || '').length > 26;
                        const isPhone = /연락처|전화번호|휴대폰|핸드폰/.test(key);
                        const isDepositor = /입금자/.test(key);
                        return (
                          <div key={key} className={isWide ? 'col-span-2 sm:col-span-3' : ''}>
                            <p className="text-[12px] font-extrabold text-gray-700 mb-0.5">{key}</p>
                            <p
                              className={`text-[15px] font-black tracking-tight leading-snug whitespace-pre-wrap ${
                                isPhone
                                  ? 'text-indigo-700'
                                  : isDepositor
                                    ? 'text-[#5B21B6]'
                                    : 'text-gray-900'
                              }`}
                            >
                              {String(value || '-')}
                            </p>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* 2. 주문 내역 및 결제 금액 (상품·수량·입금금액이 있을 때 주문서 형태로 강조) */}
                {hasOrderBlock && (
                  <div className="bg-white rounded-2xl border-2 border-purple-200 shadow-xs overflow-hidden">
                    <div className="px-4 py-2.5 bg-gradient-to-r from-purple-50 via-fuchsia-50/60 to-amber-50/50 border-b border-purple-100 flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <ShoppingCart className="w-4 h-4 text-[#6D28D9]" />
                        <h3 className="text-[13px] font-extrabold text-[#3B0764]">주문 내역 및 결제 금액</h3>
                      </div>
                      {sections.orderItemEntries.length > 0 && (
                        <span className="text-[11px] font-bold text-[#6D28D9]">
                          품목 {sections.orderItemEntries.filter(([, v]) => !isZeroQtyValue(v)).length}종 선택
                        </span>
                      )}
                    </div>

                    <div className="p-4 space-y-3">
                      {sections.orderItemEntries.length > 0 && (
                        <div className="divide-y divide-gray-100 border border-gray-100 rounded-xl overflow-hidden">
                          {sections.orderItemEntries.map(([key, value]) => {
                            const zero = isZeroQtyValue(value);
                            const cleanItemName = key.replace(/\s*수량\s*$/, '').trim() || key;
                            return (
                              <div
                                key={key}
                                className={`px-3.5 py-2.5 flex items-center justify-between gap-3 ${
                                  zero ? 'bg-gray-50/60' : 'bg-white'
                                }`}
                              >
                                <span
                                  className={`text-[13.5px] ${
                                    zero ? 'font-semibold text-gray-400' : 'font-extrabold text-gray-900'
                                  }`}
                                >
                                  {cleanItemName}
                                </span>
                                <span
                                  className={
                                    zero
                                      ? 'text-[13px] font-semibold text-gray-400'
                                      : 'px-2.5 py-1 rounded-lg bg-purple-50 border border-purple-200 text-[#4C1D95] text-[13.5px] font-black'
                                  }
                                >
                                  {String(value || '-')}
                                </span>
                              </div>
                            );
                          })}
                        </div>
                      )}

                      {depositParsed && sections.totalDepositEntry && (
                        <div className="rounded-xl p-3.5 sm:px-4 sm:py-3.5 bg-gradient-to-r from-[#F5F3FF] via-[#FAF5FF] to-[#FEF3C7]/75 border-2 border-[#C4B5FD] flex flex-wrap items-center justify-between gap-2">
                          <div>
                            <p className="text-[13px] font-black text-[#3B0764]">
                              {sections.totalDepositEntry[0]}
                            </p>
                            {depositParsed.subInfo && (
                              <span className="inline-block mt-1 px-2 py-0.5 rounded-full bg-white/90 border border-purple-200 text-[11px] font-extrabold text-[#6D28D9]">
                                {depositParsed.subInfo}
                              </span>
                            )}
                          </div>
                          <div className="text-right">
                            <span className="text-[21px] sm:text-[23px] font-black tracking-tight text-[#5B21B6]">
                              {depositParsed.mainAmount}
                            </span>
                          </div>
                        </div>
                      )}
                    </div>
                  </div>
                )}

                {/* 3. 픽업 · 일정 및 신청 상세 */}
                {sections.detailEntries.length > 0 && (
                  <div className="bg-white rounded-2xl border border-teal-200/80 shadow-xs overflow-hidden">
                    <div className="px-4 py-2.5 bg-teal-50/60 border-b border-teal-100 flex items-center gap-2">
                      <Calendar className="w-4 h-4 text-teal-700" />
                      <h3 className="text-[13px] font-extrabold text-teal-950">일정 및 상세 신청 내역</h3>
                    </div>
                    <div className="p-4 grid grid-cols-1 sm:grid-cols-2 gap-y-3.5 gap-x-5">
                      {sections.detailEntries.map(([key, value]) => {
                        const isWide = String(value || '').length > 26;
                        const isSchedule = /날짜|시간|픽업|예약/.test(key);
                        return (
                          <div key={key} className={isWide ? 'sm:col-span-2' : ''}>
                            <p className="text-[12px] font-extrabold text-gray-700 mb-0.5">{key}</p>
                            <p
                              className={
                                isSchedule
                                  ? 'text-[15px] font-black text-teal-900 tracking-tight'
                                  : 'text-[14px] font-bold text-gray-900 whitespace-pre-wrap'
                              }
                            >
                              {String(value || '-')}
                            </p>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* 4. 기타 요청사항 (항상 가장 맨 아래에 배치) */}
                {(sections.memoEntries.length > 0 || sections.customerNotice) && (
                  <div className="bg-amber-50/45 rounded-2xl border border-amber-200/90 shadow-xs overflow-hidden">
                    <div className="px-4 py-2.5 bg-amber-100/55 border-b border-amber-200/70 flex items-center gap-2">
                      <StickyNote className="w-4 h-4 text-amber-700" />
                      <h3 className="text-[13px] font-extrabold text-amber-950">기타 요청사항 및 메모</h3>
                    </div>
                    <div className="p-4 space-y-3">
                      {sections.memoEntries.map(([key, value]) => (
                        <div key={key}>
                          <p className="text-[12px] font-extrabold text-amber-900 mb-0.5">{key}</p>
                          <p className="text-[14px] font-bold text-gray-900 whitespace-pre-wrap leading-relaxed">
                            {String(value || '-')}
                          </p>
                        </div>
                      ))}
                      {sections.customerNotice && (
                        <div className="pt-2.5 border-t border-amber-200/70">
                          <p className="text-[11.5px] font-extrabold text-[#5B21B6] mb-0.5 flex items-center gap-1">
                            <MessageSquare className="w-3.5 h-3.5" />
                            사장님 전달 안내메모
                          </p>
                          <p className="text-[13.5px] font-bold text-gray-900 whitespace-pre-wrap leading-relaxed">
                            {sections.customerNotice}
                          </p>
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </div>

              {/* 하단 버튼 */}
              <div className="px-5 py-3.5 border-t border-gray-100 bg-white flex justify-end gap-2.5 rounded-b-[22px] no-print">
                <button
                  onClick={() => setSelectedResponse(null)}
                  className="px-5 py-2.5 rounded-xl text-sm font-bold text-gray-600 hover:bg-gray-100 transition-colors"
                >
                  닫기
                </button>
                <button
                  onClick={handlePrint}
                  className="flex items-center justify-center gap-2 px-6 py-2.5 bg-[#3B0764] hover:bg-[#4C1D95] text-white rounded-xl active:scale-95 transition-all text-sm font-extrabold shadow-md"
                >
                  <Printer className="w-4 h-4" />
                  주문서 출력 / PDF 저장
                </button>
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
}
