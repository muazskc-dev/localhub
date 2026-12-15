# LocalHub — Faz 1 Analiz Raporu

> **Tarihsel belge.** Bu rapor yeniden yazımdan önceki kodu (Express/Electron/Next.js sürümleri) anlatır. O kod artık repoda yok; güncel yapı için `README.md` ve `src/` dosyalarına bakın.

Tarih: 2026-12-15 · Branch: `refactor/v0.1` · Ortam: Windows 11 Pro (en-US), Node v26.13.1, npm 11.20.0
Bu fazda hiçbir kod dosyası değiştirilmedi. Eklenenler: `.gitignore` (yalnızca `node_modules/` ve `renderer/.next/`), `docs/ANALIZ.md`, `docs/SONRAKI-SURUM.md` ve `docs/analiz-ekran/*.png`.

Etiketler: **[DOĞRULANDI]** çalıştırılarak yeniden üretildi · **[STATİK]** kod okunarak tespit edildi, çalıştırılmadı · **[BELİRSİZ]** bu makinede doğrulanamadı.

---

## 1. Özet

- **Projede üç ayrı ve birbiriyle tutarsız uygulama var.** Hiçbiri tarif edilen işi yapmıyor: "açık portları ve onları tutan süreçleri listele ve yönet".
  1. `index.js` (kök): tek dosyalık Express sunucusu. Arayüz yolu yanlış olduğu için UI hiç açılmıyor.
  2. `electron/` + `renderer/`: Electron 27 + Next.js 14 masaüstü uygulaması. Kendi Express sunucusu da var.
  3. `LocalHubOSS/LocalHubOSSProject/`: Express sunucusu (`server.js`) + 174 KB'lık tek dosya HTML arayüzü. En "bitmiş" görünen kısım bu.
- Üçü de bir **proje başlatıcı** (klasör ekle, `npm run dev` çalıştır, durdur). Sistemdeki dinleyen portları listeleyen bir özellik hiçbirinde yok. Çekirdek amaç baştan yazılmalı.
- Çekirdek akış hiçbir sürümde çalışmıyor:
  - Başlatma komutu çift `/c` (Windows) ya da çift `-c` (bash) ile oluşturuluyor. Her platformda hata veriyor.
  - OSS sunucusunda framework algılama async, ama senkron çağrılıyor. Eklenen her proje boş kalıyor, başlatma `TypeError` ile çöküyor.
  - OSS arayüzünde JS parse hatası var. Arayüzdeki hiçbir buton çalışmıyor.
  - Arayüzün çağırdığı uçlar (`/api/process/*`, `/api/dev/*`, `/api/terminal/exec`) sunucuya bağlı değil. Hepsi 404 dönüyor.
  - Arayüzdeki "Logs" paneli **uydurma log satırları** üretiyor (rastgele "VITE ready in N ms").
- **Güvenlik kritik.** Üç sunucu da `0.0.0.0` ve `::` adreslerine bağlanıyor (LAN'a açık). İki ayrı uçta **uzaktan komut çalıştırma** zararsız bir PoC ile doğrulandı. Kök sunucuda bunu herhangi bir web sitesi de yapabilir (CORS `*`).
- Durdurma işlemi Windows'ta yalnızca `cmd.exe`'yi öldürüyor. **Dev sunucu yetim kalıp portu tutmaya devam ediyor** (doğrulandı). Yani araç, çözmesi gereken sorunu kendisi üretiyor.
- `npm audit` toplamı: kök 44 (6 kritik), renderer 23 (2 kritik), OSS 4 (1 kritik).

**Öneri:** Üç kod tabanını düzeltmek yerine, amaca odaklı küçük yeni bir çekirdek yazmak (Node yerleşik `http` + sade HTML/CSS/JS, sıfır ya da bir runtime bağımlılığı). Mevcut Electron/Next/proje başlatıcı kodu `legacy/` altına taşınabilir ya da silinebilir. Karar sizde (bkz. §8, Soru 1).

---

## 2. Envanter

### 2.1 Dosya ağacı (node_modules ve derleme çıktıları hariç)

```
LocalHub/
├── index.js                       # Kök Express sunucusu (9.6 KB) — package.json "main" bunu göstermiyor
├── package.json                   # Electron uygulamasının manifesti
├── server/{routes,services}/      # BOŞ klasörler
├── shared/                        # BOŞ
├── electron/
│   ├── main/index.ts (+ .js, .d.ts, .map — derleme çıktısı kaynakla aynı yerde)
│   ├── main/services/{portScanner,previewEngine,processManager,projectScanner,projectStore,settingsManager}.ts
│   ├── preload/index.ts
│   └── dist/                      # İkinci bir derleme çıktısı kopyası
├── renderer/                      # Next.js 14 + Tailwind + zustand + xterm
│   ├── src/{app,components,lib,styles}
│   └── .next/ (≈100 MB önbellek, .gitignore'a alındı)
└── LocalHubOSS/
    ├── README.md, "README (2).md", CONTRIBUTING.md, docs/** (≈200 KB vizyon/mimari belgesi)
    └── LocalHubOSSProject/
        ├── server.js              # Asıl çalışan sunucu (30 KB)
        ├── index.html             # Tek dosya UI (174 KB)
        ├── server/routes/api.js   # 30 KB — HİÇBİR YERDEN require EDİLMİYOR (ölü kod)
        ├── server/services/{processManager,logManager,projectStore,terminalManager}.js  # ölü kod
        ├── server/services/{frameworkDetector,portManager,historyManager}.js           # kullanılıyor
        ├── server/utils/{i18n.js (37 KB), logger.js}
        ├── public/{sw.js, manifest.json, icon-*.svg}
        └── data/{projects.json, history.json, logs/}   # Kişisel yollar içeren çalışma verisi repoda
```

### 2.2 Giriş noktaları ve scriptler

| Paket | Giriş | Scriptler | Node sürümü |
|---|---|---|---|
| kök `package.json` (`localhub@0.1.0`) | `main: electron/main/index.js` | `dev` (concurrently + wait-on + electron), `build`, `dist` (electron-builder), `lint`, `typecheck` | belirtilmemiş |
| `renderer/package.json` | Next.js | `dev -p 3000`, `build`, `start` | belirtilmemiş |
| `LocalHubOSSProject/package.json` (`localhub@1.0.0`) | `server.js` | `start`, `dev`, `test` (yalnızca "No tests yet" yazdırıyor) | `>=18` |

- Kök `index.js` hiçbir script tarafından çalıştırılmıyor.
- İki paket aynı adı (`localhub`) farklı sürümlerle kullanıyor.
- electron-builder yapılandırması `server/**`, `shared/**` (boş klasörler) ve `assets/icon.*` (dosyalar yok) gösteriyor. `npm run dist` başarısız olur **[STATİK]**.

### 2.3 Bağımlılıklar

**Kök (Electron):** 12 runtime bağımlılığı.
- **Hiç kullanılmayanlar:** `electron-updater`, `portscanner`, `simple-git`, `uuid` **[DOĞRULANDI: grep]**.
- `http-proxy-middleware` renderer'da da tanımlı.
- `tree-kill` yalnızca Electron processManager'da kullanılıyor.

**Renderer:** 13 bağımlılık. `http-proxy-middleware` kodda kullanılmıyor görünüyor **[STATİK]**.

**OSS:** `express`, `cors`, `ws`. Ayrıca `node_modules` içinde `package.json`'da olmayan `node-pty` kalıntısı var.

**Güncellik (`npm outdated`, öne çıkanlar):** electron 27 → 45, next 14 → 16, express 4 → 5, chokidar 3 → 6, eslint 8 → 10.

### 2.4 `npm audit` (2026-12-15)

| Paket | Kritik | Yüksek | Orta | Toplam | Öne çıkanlar |
|---|---|---|---|---|---|
| kök | 6 | 25 | 13 | 44 | simple-git (kullanılmıyor!), cross-spawn, tar, shell-quote, proxy-addr, electron (doğrudan) |
| renderer | 2 | 10 | 11 | 23 | next (doğrudan, DoS), cross-spawn |
| OSS | 1 | 2 | 1 | 4 | proxy-addr, body-parser, ws, qs — hepsi `npm audit fix` ile kapanıyor |

### 2.5 Tip kontrolü

`tsc -p electron/tsconfig.json --noEmit` ve `renderer: tsc --noEmit` hatasız geçti **[DOĞRULANDI]**.

---

## 3. Çalıştırma denemesi

| Deneme | Sonuç |
|---|---|
| `node index.js` (kök) | Başlıyor, `0.0.0.0:3001` ve `[::]:3001` adreslerinde dinliyor. `GET /` dönüşü: *"index.html not found at: …\Downloads\LocalHubOSSProject\index.html"*. Yol bir üst klasörü gösteriyor ama doğrusu `LocalHubOSS/LocalHubOSSProject`. **UI açılmıyor.** [DOĞRULANDI] |
| `PORT=3101 node server.js` (OSS) | Başlıyor, `0.0.0.0` ve `::` adreslerinde dinliyor. UI yükleniyor ama konsolda `SyntaxError: Identifier '$' has already been declared` var. **Arayüz JS'i hiç çalışmıyor.** [DOĞRULANDI] |
| OSS: proje ekle (`POST /api/projects`) | 200 dönüyor ama proje nesnesinde `name`, `framework`, `devCommand` yok. [DOĞRULANDI] |
| OSS: başlat (`POST /api/projects/:id/start`) | `TypeError: Cannot read properties of undefined (reading 'includes')`. Proje durumu sonsuza kadar `starting` kalıyor. [DOĞRULANDI] |
| OSS: `GET /api/ports/check/abc` | **Sunucu süreci çöküyor** (`ERR_SOCKET_BAD_PORT`, yakalanmamış istisna). [DOĞRULANDI] |
| Electron (`npm run dev`) | **Test edilmedi.** Yalnızca tip kontrolü yapıldı. GUI başlatılmadı. |
| Renderer (`next build`) | **Test edilmedi.** Eski bir `.next` çıktısı mevcut. |

Kök sunucuda gözlenen ek davranış: başlatılan süreç hemen çıksa bile, 3 saniyelik `setTimeout` durumu koşulsuz `running` yapıyor. Sonuç: ölü süreç "çalışıyor" görünüyor [DOĞRULANDI].

---

## 4. Mimari özet

| Konu | Kök `index.js` | Electron | OSS `server.js` |
|---|---|---|---|
| Port tespiti | `net.createServer().listen(port)` ile tek tek deneme | aynı + `netstat \| findstr` / `lsof -ti` (yalnızca kill için) | aynı (yalnızca `127.0.0.1`'e bind ederek deneme) + kill için `netstat \| findstr` / `lsof` |
| Sistemdeki tüm dinleyen portları listeleme | **yok** | **yok** | **yok** (`scanPorts()` tanımlı ama hiçbir yerden çağrılmıyor) |
| Süreç ↔ port eşleşmesi | yok | yok | yok |
| OS desteği (iddia) | Win/mac/Linux | Win/mac/Linux | Win/mac/Linux |
| OS desteği (gerçek) | başlatma her yerde bozuk | aynı | aynı. Disk istatistiği yalnızca Windows'ta |
| API | REST (Express) | IPC + REST (Express, :3001) | REST (Express) |
| UI ↔ sunucu | WebSocket `/ws` (push) | IPC + WebSocket | WebSocket `/ws` + `setInterval` polling (sistem istatistiği her 10 sn) |
| Kalıcılık | yok (bellek) | electron-store | `process.cwd()/data/*.json` |

---

## 5. Bulgular

Önem: **K** Kritik · **Y** Yüksek · **O** Orta · **D** Düşük.
Kısaltmalar: `OSS/` = `LocalHubOSS/LocalHubOSSProject/`, `EL/` = `electron/main/`.

### 5.1 Güvenlik

| ID | Önem | Yer | Ne oluyor | Yeniden üretme | Önerilen düzeltme |
|---|---|---|---|---|---|
| S-01 | **K** | `index.js:27`, `:190`, `:96` | CORS `*`. `/update` ucu `Object.assign(project, req.body)` ile `devCommand` dahil her alanı yazmaya izin veriyor. `/start` bu alanı shell'e veriyor. **Herhangi bir web sitesi kullanıcının makinesinde komut çalıştırabilir.** | [DOĞRULANDI] Origin `https://evil.example` ile proje ekle → `devCommand` alanına `echo PWNED> <scratch>/pwned_root.txt` yaz → start → dosya oluştu | Kök sunucuyu kaldır. Yeni çekirdekte shell kullanma, alan beyaz listesi kullan |
| S-02 | **K** | `OSS/server.js:601-620` | `/api/ports/kill`: `port` doğrulanmadan `execSync` içine string olarak giriyor → komut enjeksiyonu. Origin başlığı olmayan istekler serbest ve sunucu LAN'a açık → **LAN'daki herhangi bir cihaz komut çalıştırabilir.** | [DOĞRULANDI] `{"port":"59999 & echo INJECTED> <scratch>/pwned_kill.txt & rem"}` → dosya içeriği `INJECTED` | Portu `^\d+$` ve 1–65535 aralığıyla doğrula, `execFile` + argüman dizisi kullan, 127.0.0.1'e bağlan |
| S-03 | **K** | `EL/services/portScanner.ts:39,51`, `EL/index.ts:100,241` | Aynı enjeksiyon kalıbı (`exec` + `findstr :${port}`), üstelik CORS `*`. Web sitesinden tetiklenebilir. | [STATİK] | S-02 ile aynı |
| S-04 | **K** | `OSS/server.js:276-280` | `/api/system/open-folder`: `exec(\`explorer "${path}"\`)`. Tırnak kaçışıyla komut enjeksiyonu mümkün. | [STATİK] (masaüstünde Explorer penceresi açacağı için çalıştırılmadı) | `execFile('explorer', [path])` + yolun var olan bir klasör olduğunu doğrula |
| S-05 | **K** | `index.js:339`, `OSS/server.js:934`, `EL/index.ts:644` | `listen(PORT)` adres vermeden çağrılıyor → `0.0.0.0` ve `::` (tüm ağ arayüzleri). | [DOĞRULANDI] `netstat`: `0.0.0.0:3101 LISTENING`, `[::]:3101 LISTENING` | `listen(port, '127.0.0.1')` |
| S-06 | **Y** | `OSS/server.js:717-766` | WebSocket'te Origin kontrolü yok. Herhangi bir web sitesi bağlanıp `terminal_input` ile çalışan süreçlerin stdin'ine yazabilir ve tüm logları okuyabilir. | [DOĞRULANDI] Origin `https://evil.example` ile bağlantı açıldı, `ping` → `pong` | `verifyClient` ile Origin ve Host doğrula. stdin yazma özelliği kapsam dışı |
| S-07 | **Y** | `OSS/server.js:66` | CORS `!origin` → izin veriyor. Host başlığı kontrolü yok → DNS rebinding'e ve Origin göndermeyen isteklere (`<img>`, `curl`) açık. S-08 ile birleşince herhangi bir sayfa sunucuyu çökertebilir. | [DOĞRULANDI] (S-08 ile) | Host ∈ {`127.0.0.1:P`, `localhost:P`} kontrolü. Durum değiştiren uçlarda Origin zorunlu + CSRF token ya da özel başlık |
| S-08 | **Y** | `OSS/server.js:563` → `portManager.js:146` | `GET /api/ports/check/abc` → `listen(NaN)` → yakalanmamış istisna → **süreç çöker**. GET isteği olduğu için `<img src>` ile tetiklenebilir. | [DOĞRULANDI] | Girdi doğrulama + global hata yönetimi |
| S-09 | **Y** | `OSS/server.js:607-616`, `EL/portScanner.ts:39-48` | Kill işleminde `findstr :${port}` alt dize eşleştiriyor: `:310` → `:3101`, `:80` → `:8080` ve uzak adres sütunu da eşleşiyor. **Yanlış süreç öldürülür.** PID doğrulaması ve sistem süreci koruması yok (`/F` ile zorla öldürme). | [DOĞRULANDI] `netstat -ano \| findstr :310 \| findstr LISTENING` → 3101'deki süreci döndürdü | Netstat çıktısını sütun bazında ayrıştır, yerel port sütununu tam eşleştir. PID ≤ 4, kritik süreç adları ve LocalHub'ın kendisi için koruma, onay adımı |
| S-10 | **O** | `OSS/index.html:1945`, `:3204` vb. | `innerHTML` içine proje yolu ve script adları kaçışsız ekleniyor → XSS. Proje yolu API'den gelir (bkz. S-02: LAN). | [STATİK] | `textContent` kullan |
| S-11 | **O** | `OSS/server.js:302-353` | `path` hiç doğrulanmıyor (var mı, klasör mü). Uydurma yollar kaydediliyor. | [DOĞRULANDI] (scratch yolu kabul edildi) | Yeni çekirdekte bu uç olmayacak |
| S-12 | **O** | `OSS/index.html` `<head>` | Google Fonts CDN'den yükleniyor → çevrimdışı çalışmıyor ve gizlilik sorunu. | [DOĞRULANDI] (Playwright, harici istek listesi) | Fontları yerelden sun (Faz 4) |
| S-13 | **D** | `OSS/data/*.json`, `logs/` | Kişisel dosya yolları repoda. | [DOĞRULANDI] | `.gitignore` + silme (veriler eski/test verisi) |

### 5.2 İşlevsel hatalar

| ID | Önem | Yer | Ne oluyor | Yeniden üretme | Düzeltme |
|---|---|---|---|---|---|
| F-01 | **K** | `index.js:96`, `OSS/server.js:204`, `EL/services/processManager.ts:155` | `shellArgs.concat(command).join(' ')` → `cmd.exe /c "/c npm run dev"` → `'/c' is not recognized`. Bash'te `bash -c "-c npm run dev"` → `invalid option`. **Hiçbir platformda proje başlamıyor.** | [DOĞRULANDI] `spawnSync('cmd.exe',['/c','/c echo hi'])` → exit 1. bash → exit 2 | (Kapsam kararına bağlı) |
| F-02 | **K** | `OSS/server.js:112`, `:321` + `frameworkDetector.js:206` | `detect()` async ama `await` edilmeden kullanılıyor → `detection` bir Promise → tüm alanlar `undefined`. | [DOĞRULANDI] | — |
| F-03 | **K** | `OSS/index.html:1432` ve `:1837` | Aynı script içinde `function $` ve `const $` → SyntaxError → **tüm UI mantığı çalışmıyor** (liste, butonlar, arama). | [DOĞRULANDI] Playwright `pageerror` | — |
| F-04 | **K** | `OSS/index.html` → `server.js` | UI `/api/process/start/:id`, `/api/process/stop/:id`, `/api/dev/*`, `/api/terminal/exec` çağırıyor. Bu uçlar yalnızca bağlanmamış `server/routes/api.js` içinde → 404. | [DOĞRULANDI] 4 uç da 404 | — |
| F-05 | **K** | `OSS/server.js:455`, `index.js:148` | Windows'ta `taskkill /F /PID <cmd.exe>` (`/T` yok) → yalnızca kabuk ölüyor, **dev sunucu yetim kalıp portu tutuyor.** | [DOĞRULANDI] `cmd /c node srv.js` → taskkill → port 4599 hâlâ LISTENING, PID aynı | Süreç ağacını sonlandır (`taskkill /T`, POSIX'te süreç grubu) |
| F-06 | **Y** | `OSS/index.html:1866-1908` | "Logs" paneli `LOG_POOLS` içinden **rastgele sahte log satırları** üretiyor (her 4.2 sn'de bir). Kullanıcıyı yanıltıyor. | [STATİK] (F-03 yüzünden şu an zaten çalışmıyor) | Kaldır |
| F-07 | **Y** | `portManager.js:146`, `EL/portScanner.ts:18` | Port müsaitliği yalnızca `127.0.0.1`'e bind denenerek kontrol ediliyor. Windows'ta `0.0.0.0`/`::` üzerinde dinleyen port "müsait" görünüyor. | [DOĞRULANDI] Sunucu 3101'de dinlerken `/api/ports/check/3101` → `available: true` | Port listesini OS'tan al (netstat / lsof / ss), bind denemesine güvenme |
| F-08 | **Y** | `OSS/server.js:408` | `detection?.defaultPort`: `detection` bu kapsamda tanımsız → `project.port` boşsa `ReferenceError` (history'den yüklenen projelerde port yok). | [STATİK] | — |
| F-09 | **Y** | `OSS/server.js:607-616` | Netstat IPv4 ve IPv6 için aynı PID'i iki kez döndürüyor. İkinci `taskkill` "not found" ile `execSync` hatası fırlatıyor → başarılı kill bile `success:false` raporlanıyor. | [DOĞRULANDI] (aynı davranış test scriptinde yeniden üretildi) | PID'leri tekilleştir |
| F-10 | **Y** | `index.js:122-126` | Süreç hemen çıksa bile 3 sn sonra durum koşulsuz `running` oluyor. | [DOĞRULANDI] | Durumu gerçek HTTP sağlık kontrolünden türet |
| F-11 | **O** | `OSS/server.js:541-544` | `/script` ucu `script` parametresini hesaplıyor ama kullanmıyor. Her zaman `devCommand`'ı çalıştırıyor. | [STATİK] | — |
| F-12 | **O** | `OSS/server.js:565`, `:603` | `getForProject(port.toString())` projectId bekliyor, port veriliyor → hep `null`. | [DOĞRULANDI] (`reservedBy: null`) | — |
| F-13 | **O** | `historyManager.js:15` | Veri klasörü `process.cwd()/data`. Sunucu farklı klasörden başlatılınca veriler kayboluyor ya da başka yere yazılıyor. | [DOĞRULANDI] (scratch/run/data oluştu) | OS'a uygun yapılandırma dizini (`%APPDATA%`, `~/.config`) |
| F-14 | **O** | `OSS/server.js:832` | Disk istatistiği yalnızca Windows'ta. Diğer OS'larda 0. | [STATİK] | Kapsam dışı (bkz. SONRAKI-SURUM) |
| F-15 | **O** | `index.js:31` | UI yolu yanlış. | [DOĞRULANDI] | — |

### 5.3 Platform uyumu

| ID | Önem | Konu | Not |
|---|---|---|---|
| P-01 | **Y** | Türkçe Windows'ta `netstat` | `findstr LISTENING` ile filtreleniyor. Yerelleştirilmiş Windows'ta durum sütunu çevrilmiş olabilir (ör. TR'de "DİNLİYOR"). **[BELİRSİZ]**: bu makine en-US olduğu için doğrulanamadı. Durum metnine bağlı olmayan yöntemler daha güvenli: `netstat -ano -p TCP` çıktısında yabancı adres `0.0.0.0:0` / `[::]:0` ise dinleme durumudur. Alternatif PowerShell `Get-NetTCPConnection -State Listen` (durum enum olarak döner, yerelleştirilmez). |
| P-02 | **Y** | macOS/Linux | `lsof` minimal Linux'ta yok, `ss` yedeği de yok. `kill -9` doğrudan SIGKILL, nazik sonlandırma yok. **Test edilmedi** (yalnızca Windows makine var). |
| P-03 | **O** | Kabuk | `/bin/bash` sabit kodlanmış (Alpine vb. sistemlerde yok). |
| P-04 | **O** | Komut çıktısı kodlaması | `execSync(..., 'utf8')`: Türkçe Windows'ta konsol kod sayfası 857 olduğu için süreç adlarındaki Türkçe karakterler bozulabilir. **[BELİRSİZ]** |
| P-05 | **D** | Yol ayrımı | `split(/[\\/]/)` doğru. `C:/…` ile `C:\…` aynı proje olarak tanınmıyor (tekrar eden kayıt) [STATİK]. |

### 5.4 Dayanıklılık

| ID | Önem | Konu |
|---|---|---|
| R-01 | **Y** | Global `uncaughtException`/`unhandledRejection` işleyicisi yok. Async route hataları ve geçersiz girdi süreci düşürüyor (S-08). |
| R-02 | **O** | `execSync` çağrıları timeout'suz (`/api/ports/kill`, `where powershell`, `which`) → event loop bloklanabilir. |
| R-03 | **O** | `findAndReserve` mutex'i `while (_allocating) await sleep(10)` şeklinde meşgul bekleme yapıyor. Tarama 3000–9999 aralığında tek tek ilerliyor (en kötü durumda 7000 bind). |
| R-04 | **O** | `addLog` → `flushLogBroadcast` her seferinde tüm projelerin son satırını herkese gönderiyor. Abonelik filtresi yok, logların bir kısmı kayboluyor (yalnızca son satır gidiyor). |
| R-05 | **D** | UI'da 10 sn'lik polling + `setInterval` sayaçları temizlenmiyor [STATİK]. |
| R-06 | **D** | SIGINT'te `stopProject` → taskkill async; süreç çıkmadan `process.exit` (F-05 ile birleşince yetim süreç bırakıyor). |

### 5.5 Kod kalitesi

| ID | Önem | Konu |
|---|---|---|
| Q-01 | **Y** | Üç paralel uygulama + iki derleme çıktısı kopyası (`electron/main/*.js` ve `electron/dist/`). Aynı mantık (findAvailablePort, start/stop, detectFramework) en az 3 kez kopyalanmış. |
| Q-02 | **Y** | Ölü kod: `OSS/server/routes/api.js` (30 KB), `processManager.js`, `logManager.js`, `projectStore.js`, `terminalManager.js`, `findAndReservePort()`, `scanPorts()`, boş `server/` ve `shared/`. |
| Q-03 | **O** | `index.html` 174 KB tek dosya. İçinde 37 KB i18n, sahte veri ve iki `$` tanımı var. |
| Q-04 | **O** | ~200 KB vizyon/mimari belgesi (`LocalHubOSS/docs`) ile gerçek kod arasında büyük fark var. Mevcut belgeler var olmayan özellikleri anlatıyor (plugin sistemi, PostgreSQL/Redis geçişi). İki README var: `README.md` ve `README (2).md`. |
| Q-05 | **D** | Tutarsız sürüm/ad (`localhub` 0.1.0 ve 1.0.0), `logger.warn` tanımsız (`server.js:69` → CORS reddi 500 dönüyor) [DOĞRULANDI], UI'da sabit kodlu kullanıcı "Zentra / Developer". |

---

## 6. Amaç boşluğu

> **Güncelleme:** Amaç netleşti ve kapsam genişledi. Proje başlatma artık kapsam içinde. Güncel kapsam için §9'a bakın. Bu bölüm ilk varsayımla yazıldı ve kayıt olarak duruyor.

Görev metnindeki "Projenin amacı" alanı **doldurulmamış** (`[BURAYA 1-2 CÜMLE YAZ…]`). Aşağıdaki analiz Bağlam bölümündeki tanıma göre yapıldı: *"açık kalmış veya eskimiş localhost portlarını ve bunları tutan süreçleri tek bir web panelinde gösteren ve yöneten yerel araç"*.

| Çekirdek ihtiyaç | Mevcut durum |
|---|---|
| Sistemdeki tüm dinleyen TCP portlarını listele | **Yok.** Yalnızca LocalHub'ın kendi başlattığı projeler biliniyor. |
| Port → PID → süreç adı / komut / çalışma dizini | **Yok.** |
| Proje adı tahmini (cwd → `package.json` adı) | Yok. Framework algılama var ama bozuk (F-02). |
| Çalışma süresi, bellek | Yok. Yalnızca sistem geneli CPU/RAM var. |
| HTTP sağlık kontrolü | Yok. "running" durumu 3 sn'lik bir zamanlayıcıdan geliyor (F-10). |
| Eski/yetim süreç tespiti | Yok. Aksine araç kendisi yetim süreç üretiyor (F-05). |
| Güvenli kill (onay, nazik → zorla, koruma) | Yok. Doğrudan `/F` / `kill -9`, yanlış eşleşme (S-09). |
| Tarayıcıda aç / URL kopyala / filtre / yenile | UI'da var ama JS çalışmıyor (F-03). |
| Porta etiket verme (yerel yapılandırma) | Yok. |

**Kapsam dışı kalması önerilenler** (çekirdek amaca hizmet etmiyor): proje ekleme/başlatma, terminal/komut çalıştırma, `.env` düzenleme, VS Code'da açma, git dalı, sistem CPU/RAM/disk istatistiği, i18n (11 dil), PWA/service worker, Electron paketi, "Focus Mode"/"Auto Stop". Bunlar `docs/SONRAKI-SURUM.md` dosyasına yazıldı.

---

## 7. Arayüz denetimi (OSS `index.html`)

Ekran görüntüleri: `docs/analiz-ekran/desktop-light.png`, `desktop-dark.png`, `mobile.png`, `keyboard-focus.png` (Edge, Playwright-core, 1440×900 ve 390×844).

| Konu | Gözlem |
|---|---|
| Çalışırlık | Ekran tamamen statik. JS parse hatası yüzünden eklenmiş bir proje olduğu hâlde boş durum gösteriliyor, CPU/RAM "—". |
| Bilgi hiyerarşisi | Ekranın büyük kısmı amaca hizmet etmeyen öğelere ayrılmış: sol menü (Dashboard/Projects/Favorites/Recent/Settings), 3 sayaç kartı, sistem metrikleri, profil kartı, "Focus Mode / Auto Stop / Port Manager" kartları, boş sağ panel. Asıl bilgi (port listesi) hiç yok. |
| Tema | Açık ve koyu ekran görüntüleri **aynı**. `prefers-color-scheme` kullanılmıyor, yalnızca "true black" anahtarı var. |
| Boş / yükleniyor / hata durumları | Yalnızca boş durum var. Yükleniyor ve sunucuya ulaşılamıyor durumları yok. |
| Kontrast | Gri üstüne gri ikincil metin ("Only one project runs at a time", "SYSTEM", sayaç etiketleri) koyu zeminde AA sınırının altında görünüyor. **Ölçülmedi**, Faz 4'te ölçülecek. |
| Klavye | `:focus` kuralları ve `prefers-reduced-motion` mevcut. Tab sırası tema butonundan başlıyor. `⌘K` rozeti Windows'ta yanlış ve JS çalışmadığı için kısayol da çalışmıyor. |
| Etiketleme | Görünür 13 butonun hepsinin erişilebilir adı var, 3 input etiketli. `lang="tr"` ama içerik İngilizce. `<h1>` boş. |
| Dar ekran | 390 px'te sidebar içerikle birlikte üste yığılıyor. Ana içerik ancak ilk ekranın altında başlıyor, arama çubuğu ve butonlar sığmıyor. |
| Jenerik "yapay zeka görünümü" | Cam efekti (`glass`), büyük yuvarlatılmış kartlar, aralıklı büyük harf eyebrow metni ("LOCALHUB // DASHBOARD"), anlamsız sayaç kartları, sahte kullanıcı profili, işlevsiz toggle'lar, sahte log akışı. Geliştirici aracından çok bir şablon gibi duruyor. |
| Çevrimdışı | Google Fonts (Inter, JetBrains Mono) CDN'den yükleniyor. |

---

## 8. Önerilen fazlar (ilk taslak — §9.6 ile güncellendi)

1. **Faz 2 — Temizlik + güvenli çekirdek iskeleti:**
   - Kapsam kararı (Soru 1) sonrası eski kodu kaldır ya da `legacy/` altına taşı.
   - Tek giriş noktası (`bin/localhub.js`), Node yerleşik `http` (Express'e gerek yok), `127.0.0.1` bind, Host/Origin kontrolü, durum değiştiren uçlarda CSRF token.
   - `execFile` + argüman dizisi, PID/port doğrulama, kritik süreç koruması.
   - `npm test`: sahte HTTP sunucuları (biri takılı) ile smoke test (`node:test`, bağımlılık yok).
2. **Faz 3 — Çekirdek işlev:**
   - Port listesi: Windows'ta `netstat -ano` + `Get-CimInstance Win32_Process` (komut satırı, başlangıç zamanı, bellek), macOS'ta `lsof -nP -iTCP -sTCP:LISTEN`, Linux'ta `ss -ltnpH` ve yedek olarak `/proc`.
   - Sağlık kontrolü, yetim tespiti, ağaç kill (nazik → zorla), etiketler.
3. **Faz 4 — Arayüz (Geist yönergesiyle):** sade HTML/CSS/JS, yerel Geist fontları.
4. **Faz 5 — Yayın:** README, LICENSE, `bin`, `files`, `engines`, `npm pack` doğrulaması.

---

## 9. Netleşen amaç, benzer projeler ve yeni kapsam

### 9.1 Amaç (kullanıcı tarafından netleştirildi)

> Geliştiricinin yerelde proje çalıştırırken karmaşık terminallerle, paketlerle ve portlarla tek tek uğraşması yerine, bunların hepsini **tek bir panelden** yönetebilmesi.

Eski vizyon belgesi (`LocalHubOSS/docs/about/VISION.md`) aynı fikri şöyle özetliyor: *"Click project → Server starts → Preview shows. That's it."* Belgedeki "terminal emülasyonu yok, git yok, AI yok" odak ilkesi de bu amaçla uyumlu. Sorun fikirde değil uygulamada: üç yarım uygulama, hiçbirinin çekirdeği çalışmıyor (§5).

### 9.2 Benzer projeler (araştırma: 2026-12-15, web araması; özellikler üçüncü taraf özetlerinden alındı, her biri tek tek kurulup denenmedi)

| Proje | Tür | Ne yapıyor | LocalHub için çıkarım |
|---|---|---|---|
| [typicode/hotel](https://github.com/djyde/hotel) (+ çatallar: chalet) | npm CLI + tarayıcı UI | Uygulamayı bir kez kaydet, tarayıcıdan başlat/durdur, port yerine yerel alan adı. Uygulamanın `PORT` env değişkenini okuması gerekiyor. | En yakın öncül. Artık bakımı yapılmıyor. **`PORT`'a güvenmek zayıf nokta** (Vite gibi araçlar bu değişkeni yok sayıyor). |
| [vercel-labs/portless](https://github.com/vercel-labs/portless) | CLI + proxy | `portless run next dev` → `https://myapp.localhost`. Sabit adlar, 4000–4999 aralığından geçici port, HTTPS, AI ajanları için MCP. 1.0 öncesi; Windows desteği resmi sürümde listelenmiyor (bir çatal ekliyor). | Adlandırılmış URL fikri güçlü ama proxy ve sertifika yönetimi v0.1 için büyük iş → sonraki sürüm. |
| [getlocalhost.app](https://mcpservers.org/servers/marcellosso/localhost) | Masaüstü uygulaması | Dev sunucuları, worker'ları ve DB'leri tek pencereden yönetiyor. **Süreç ağacını öldürüyor**. Docker Compose desteği ve AI ajanları için MCP sunucusu var. | Doğrudan rakip. Masaüstü kurulumu gerektiriyor. LocalHub `npx` ile sıfır kurulumda çalışmalı. |
| [jeffreese/localhost](https://github.com/jeffreese/localhost) | Web paneli | Dinleyen TCP portlarını pasif olarak tarayıp JS dev sunucularını projelerle eşleştiriyor. Nasıl başlatıldığı fark etmiyor. | **Pasif keşif** fikri doğrudan alınmalı. Proje erken aşamada görünüyor. |
| [PortKiller](https://docsearch.algolia.com/mcp/docs/repo/productdevbook/port-killer), [Port Pilot](https://flaviocopes.com/apps/port-pilot/?os=windows) | Tepsi / menü çubuğu | Dinleyen portlar → süreç, arama, nazik ya da zorla kill. Port Pilot kill öncesi süreç zincirini ve projeyi gösterip onay istiyor. | Port paneli ve güvenli kill akışı için iyi referans. Bu araçlar proje çalıştırmıyor. |
| process-compose, exo, mprocs | Terminal (TUI) | Procfile/YAML ile çoklu süreç, bağımlılık sırası, yeniden başlatma politikası. | Güçlü ama terminal tabanlı ve yapılandırma istiyor. LocalHub'ın hedefi sıfır yapılandırma. |

**Pazardaki boşluk:** Araçlar ikiye ayrılıyor. Ya proje başlatıyorlar (hotel, getlocalhost) ya da portları gösterip kill ediyorlar (PortKiller, Port Pilot). İkisini birleştirip **"bu portu ne tutuyor, hangi projeye ait, benim mi başlattım, yetim mi"** sorusunu tek ekranda yanıtlayan, `npx` ile kurulumsuz çalışan, çapraz platform bir web paneli yok. LocalHub'ın dürüst farkı bu olabilir.

### 9.3 v0.1 kapsamı (önerilen, onay bekliyor)

**A. Projeler (başlatıcı)**
1. Proje ekleme. Tarayıcı gerçek klasör yolu veremediği için iki yöntem:
   - (a) yol yapıştırma + doğrulama (klasör var mı, `package.json` içeriyor mu);
   - (b) bir kök klasörü (ör. `~/dev`) bir seviye tarayıp `package.json` içeren klasörleri listeleme.
2. Paket yöneticisini lock dosyasından algılama (npm, pnpm, yarn, bun). `package.json` içindeki **tüm scriptleri** listeleyip herhangi birini çalıştırma. Script adı yalnızca `package.json` anahtarlarından seçilebilir, serbest komut yok.
3. **Paket durumu:** `node_modules` yok ya da lock dosyası `node_modules`'tan yeni → "Install needed" uyarısı ve tek tıkla `<pm> install`.
4. Canlı log: SSE ile push, ANSI renkleri, temizleme. Sahte log yok. Etkileşimli terminal yok (v0.1 dışı).
5. **Gerçek port tespiti:** Başlatılan sürecin ağacına ait dinleyen portlar OS'tan okunur. Yedek yöntem logdaki `http://localhost:NNNN` satırı. `PORT` env değişkeni yalnızca bir öneri olarak verilir.
6. Durdurma ve yeniden başlatma süreç **ağacını** sonlandırır: önce nazik, zaman aşımında zorla. LocalHub kapanırken başlattığı her şeyi kapatır.
7. **Port çakışması akışı:** "3000 portu PID 1234 tarafından tutuluyor (my-app, yetim) — kapatıp başlatılsın mı?"

**B. Portlar (pasif keşif)**
8. Sistemdeki dinleyen TCP portlarının listesi: port, PID, süreç adı, komut, tahmini proje, çalışma süresi, bellek.
9. Kayıtlı projelerle eşleştirme. Kaynak etiketi: "LocalHub başlattı" / "dışarıdan başlatıldı" / "yetim" (ebeveyni ölmüş).
10. HTTP sağlık kontrolü (yanıt var mı, durum kodu, süre).
11. Güvenli kill: onay adımı, ağaç kill, sistem süreçlerini ve LocalHub'ın kendisini koruma.
12. Tarayıcıda aç, URL kopyala, filtre ve arama, yenile, porta etiket verme.

**C. Altyapı**
13. Tek npm paketi, `npx localhub`. Node ≥ 20. **Hedef sıfır runtime bağımlılığı**: Node yerleşik `http` + SSE + `child_process` yeterli; Express, ws ve cors gerekmiyor.
14. Güvenlik: yalnızca `127.0.0.1`, Host ve Origin kontrolü, oturum başına rastgele token (durum değiştiren her istekte), `execFile`/`spawn` + argüman dizisi, girdi doğrulama.
15. Yapılandırma OS'a uygun klasörde: `%APPDATA%\localhub`, `~/Library/Application Support/localhub`, `$XDG_CONFIG_HOME/localhub`.
16. `npm test`: `node:test` + sahte sunucularla smoke test (biri takılı).

**Platform notları (önceden belirlenen riskler):**
- Windows'ta bir sürecin çalışma dizini (cwd) WMI ile okunamıyor. Proje tahmini komut satırındaki yollardan yukarı doğru `package.json` aranarak yapılacak; sezgi belgelenecek.
- Windows'ta konsol süreçlerine "nazik" sonlandırma sinyali göndermenin güvenilir yolu yok. Akış: `taskkill /T`, olmazsa `taskkill /T /F`. Bu sınırlama dürüstçe belgelenecek.
- Türkçe Windows: durum metnine bağlı olmamak için `Get-NetTCPConnection -State Listen` (enum değer) kullanılacak.

### 9.4 Silinecekler (öneri)

Git geçmişinde (`master`, commit `f3ee22c`) duracakları için kalıcı kayıp yok.

| Silinecek | Neden |
|---|---|
| `electron/` (kaynak + iki derleme kopyası) | `npx` hedefiyle çelişiyor. ~150 MB çalışma zamanı, 44 açık. |
| `renderer/` (Next.js, Tailwind, zustand, xterm) | Tek sayfalık bir panel için framework ve derleme adımı gereksiz. |
| Kök `index.js`, `package.json`, `package-lock.json` | Yenisiyle değişecek. |
| Boş `server/`, `shared/` | Boş. |
| `LocalHubOSS/` tamamı: `server.js`, 174 KB `index.html`, ölü servisler, `i18n.js`, `sw.js`/PWA, `data/`, `README (2).md`, ~200 KB vizyon/mimari/plugin/PostgreSQL/Redis belgesi | Çalışmıyor ya da var olmayan özellikleri anlatıyor. Tek değerli fikirler (vizyon, framework → varsayılan port tablosu) yeni koda ve README'ye taşınacak. |

**Korunacak / yeniden kullanılacak:**
- Fikirler: vizyon cümlesi, framework algılama tablosu, `PortManager`'daki ayrılmış portlar (DB portları) listesi.
- Kod doğrudan taşınmayacak; hataları ve güvenlik açıkları nedeniyle temiz yazılacak.

### 9.5 Sonraki sürüme bırakılanlar

`docs/SONRAKI-SURUM.md` dosyasına bakın. Öne çıkanlar:
- Adlandırılmış `.localhost` URL'leri (portless benzeri)
- AI ajanları için MCP sunucusu (getlocalhost ve portless'ta var)
- Monorepo workspace'leri
- Docker Compose
- Etkileşimli terminal (node-pty)
- `.env` düzenleyici
- Tepsi uygulaması

### 9.6 Güncel faz planı

1. **Faz 2 — Temizlik + güvenli çekirdek:**
   - §9.4'teki silmeler.
   - Yeni iskelet (`bin/`, `src/`, `public/`).
   - Güvenlik katmanı (madde 14).
   - OS port/süreç okuyucuları (Windows öncelikli) ve ağaç kill.
   - Smoke testler.
2. **Faz 3 — Çekirdek işlev:** §9.3 A ve B maddeleri (minimal UI ile).
3. **Faz 4 — Arayüz:** Geist yönergesi, yerel fontlar, açık/koyu tema, kısayollar, erişilebilirlik.
4. **Faz 5 — Yayın:** README (benzer araçlarla dürüst karşılaştırma dahil), LICENSE, CHANGELOG, `npm pack` doğrulaması.
