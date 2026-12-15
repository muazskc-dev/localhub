# Sonraki sürüm fikirleri (v0.1 kapsamı dışında)

v0.1'e alınmayacak ama ileride değerlendirilebilecek fikirler. Bu dosyadaki maddeler uygulanmadı.

- **Adlandırılmış URL'ler:** `my-app.localhost` gibi sabit adlar, yerel proxy ve isteğe bağlı HTTPS (vercel-labs/portless ve hotel'deki fikir).
- **MCP sunucusu:** AI kodlama ajanları çalışan projeleri ve portları görebilsin, ikinci bir dev sunucu başlatmasınlar.
- **Monorepo:** pnpm/npm/yarn workspace'lerini algılayıp alt paketleri ayrı proje olarak gösterme.
- **Docker Compose** servislerini ve konteyner portlarını gösterme.
- **Etkileşimli terminal:** node-pty (native bağımlılık) ile. Güvenlik modeli ayrıca tasarlanmalı.
- **Projeye özel ayarlar:** `.env` okuma/yazma, ortam değişkeni profilleri.
- **Entegrasyonlar:** editörde açma (VS Code/Cursor), git dalı gösterimi.
- **Paketler:** güncel olmayan paketler / `npm audit` özeti.
- **Gelişmiş başlatma:** birden fazla projeyi birlikte başlatma (gruplar), bağımlılık sırası.
- **Yeniden başlatma politikaları:** çökünce yeniden başlat.
- **Bildirimler:** port boşaldığında ya da dolduğunda, proje çöktüğünde.
- **Ek port türleri:** UDP, WSL ve Docker port eşleştirmesi.
- **Masaüstü kabuğu:** tepsi uygulaması, global kısayol.
- **Arayüz:** çoklu dil (i18n), sistem geneli CPU/RAM/disk göstergesi.
