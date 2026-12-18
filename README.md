# RELAY PEN — 함께 쓰는 릴레이 소설 플랫폼

한 사람이 시작하고, 모두가 이어 쓰는 이야기. **RELAY PEN**은 투표 채택방(`vote`)과 선착순 턴제방(`turn`)을 지원하는 릴레이 소설 웹앱입니다.

- 프로덕션: https://relay-pen-gold.vercel.app/
- 저장소: https://github.com/woolim600-a11y/relay-pen
- 백엔드: Firebase Auth (이메일/비밀번호 + Google) · Cloud Firestore (asia-northeast3 서울)

## 주요 기능

| 기능 | 설명 |
| --- | --- |
| 🏆 투표 채택방 | 라운드마다 후보 챕터 제출(🖋 1펜) → 1인 1표 투표 → 방장이 라운드 마감 시 최다 득표작이 정식 챕터로 채택되고 다음 라운드 시작 |
| ⚡ 선착순 턴제방 | 다음 차례를 잡은 작가가 바로 챕터를 이어 씀(🖋 1펜). 같은 작가의 연속 작성 불가, 목표 챕터 수에 도달하면 자동 완결 |
| 🖋 펜 시스템 | 신규 가입 시 환영 펜 2개 지급. 방 생성·후보 제출·챕터 작성에 1펜씩 Firestore 트랜잭션으로 원자적 차감. 이야기 읽기는 100% 무료(비로그인 가능) |
| 💛 후원 충전 | 후원 계좌 안내(`settings/donation`) + 티어(1,000원=펜 3개 / 3,000원=펜 10개 / 5,000원=펜 20개) + 입금자명·메모 신청 → `pen_requests`에 `pending` 등록 |
| 🛠 관리자 패널 | `woolim600@gmail.com` · `atelier.select.kr@gmail.com` 전용. 1클릭 "승인 및 펜 지급"(요청 승인 + 사용자 펜 증가 원자 처리), 거절, 후원 계좌 설정, 방·챕터·후보 관리 |

## 폴더 구조

```
relay-pen/
├── index.html          # 앱 셸 · SEO/OG/PWA 메타
├── css/styles.css      # 다크 네이비 + 샴페인 골드 에디토리얼 디자인
├── js/app.js           # Firebase Auth/Firestore 연동 SPA 로직 (ES module)
├── manifest.json       # PWA 매니페스트
├── sw.js               # 네트워크 우선 서비스 워커
├── icons/              # 앱 아이콘 · OG 이미지
├── firestore.rules     # Cloud Firestore 보안 규칙 (콘솔에 게시한 원본)
├── robots.txt / sitemap.xml / vercel.json
```

## Firestore 데이터 모델

- `settings/donation` — `{ bankName, accountNumber, accountHolder, notice }`
- `users/{uid}` — `{ displayName, email, photoURL, pens, role, createdAt, updatedAt }`
- `rooms/{roomId}` — `{ title, genre, theme, prologue, mode: 'vote'|'turn', ownerId, ownerName, status: 'open'|'closed', round, roundDeadline, roundDurationDays, targetChapters, chapterCount, participantCount, writers[], lastWriterId, lastWriterName }`
  - `rooms/{roomId}/chapters/{chapterId}` — `{ index, round, title, content, authorId, authorName, source: 'turn'|'vote', candidateId?, votes?, createdAt }`
  - `rooms/{roomId}/candidates/{candidateId}` — `{ title, content, authorId, authorName, round, voteCount, createdAt }`
  - `rooms/{roomId}/votes/{uid}` — `{ round, candidateId, voterName, createdAt }` (라운드당 1표)
- `pen_requests/{reqId}` — `{ uid, userEmail, userName, depositorName, memo, tierLabel, tierPrice, amount, pens, status: 'pending'|'approved'|'rejected', processedAt?, processedBy?, createdAt }`
