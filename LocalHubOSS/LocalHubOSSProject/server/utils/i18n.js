/**
 * i18n - Internationalization Module
 *
 * Supports 12 languages:
 * - Turkish (tr)
 * - English (en)
 * - Russian (ru)
 * - German (de)
 * - French (fr)
 * - Chinese Simplified (zh)
 * - Japanese (ja)
 * - Spanish (es)
 * - Korean (ko)
 * - Arabic (ar) - RTL
 * - Portuguese (pt)
 * - Hindi (hi)
 */

const fs = require('fs');
const path = require('path');

// All translations
const translations = {
    tr: {
        // Navigation
        nav_dashboard: 'Panel',
        nav_projects: 'Projeler',
        nav_favorites: 'Favoriler',
        nav_recent: 'Son Kullanılan',
        nav_settings: 'Ayarlar',

        // Actions
        new_project: 'Yeni Proje',
        add_project: 'Proje Ekle',
        remove_project: 'Projeyi Sil',
        run_project: 'Projeyi Çalıştır',
        stop_project: 'Projeyi Durdur',
        restart_project: 'Projeyi Yeniden Başlat',
        open_preview: 'Önizlemeyi Aç',
        open_in_browser: 'Tarayıcıda Aç',

        // Status
        status_active: 'Aktif Proje',
        status_selected: 'Seçili Proje',
        status_running: 'Çalışıyor',
        status_stopped: 'Durduruldu',
        status_starting: 'Başlatılıyor',
        status_stopping: 'Durduruluyor',
        status_not_running: 'Çalışmıyor',

        // Focus Mode
        focus_mode: 'Odak Modu',
        focus_mode_desc: 'Aynı anda yalnızca bir proje çalışır',
        auto_stop: 'Otomatik Durdur',
        auto_stop_desc: 'Geçiş yapınca projeleri durdur',

        // Console
        tab_logs: 'Kayıtlar',
        tab_terminal: 'Terminal',
        tab_status: 'Durum',
        clear: 'Temizle',
        no_logs: 'Henüz kayıt yok.',
        no_logs_hint: 'Çıktıyı görmek için projeyi çalıştır.',

        // Empty States
        empty_projects_title: 'Henüz proje yok',
        empty_projects_sub: 'Eklediğin projeler burada görünür.',
        hero_empty_title: 'İlk <em>projeni</em> ekle',
        hero_empty_sub: 'Bir klasör seç; LocalHub framework\'ü, portu ve çalıştırma komutunu otomatik algılasın.',

        // Project Info
        framework: 'Framework',
        command: 'Komut',
        port: 'Port',
        pid: 'PID',
        uptime: 'Süre',
        memory: 'Bellek',
        auto_detected: 'otomatik algılandı',

        // System
        system: 'SİSTEM',
        cpu: 'CPU',
        ram: 'RAM',
        disk: 'Disk',

        // Settings
        settings_title: 'Ayarlar',
        language: 'Dil',
        theme: 'Tema',
        theme_dark: 'Koyu',
        theme_light: 'Açık',

        // Messages
        project_added: 'Proje eklendi',
        project_removed: 'Proje silindi',
        project_started: 'Proje başlatıldı',
        project_stopped: 'Proje durduruldu',
        focus_stopped: 'Odak Modu: kaynak ayırmak için bu proje durduruldu',
        process_terminated: 'İşlem kullanıcı tarafından sonlandırıldı',
        port_conflict: 'Port çakışması: {port} kullanımda',

        // Validation
        name_required: 'Proje adı gerekli',
        path_required: 'Klasör yolu gerekli',
        path_not_exist: 'Klasör mevcut değil',

        // User
        developer: 'Geliştirici',
        welcome_back: 'Tekrar hos geldin, {name}',
        subtitle: 'Projelerini tek tıkla çalıştır.',

        // Modal
        modal_title: 'Proje <em>ekle</em>',
        modal_name_label: 'Proje adı',
        modal_name_placeholder: 'örn. Harika Uygulamam',
        modal_path_label: 'Klasör yolu',
        modal_framework_label: 'Framework',
        auto_detect: 'Otomatik',
        cancel: 'Vazgeç',
        add: 'Projeyi Ekle',

        // Search
        search_placeholder: 'Proje ara...',
        no_results: '"{q}" ile eşleşen proje yok.',

        // Misc
        your_projects: 'Projelerin',
        view_all: 'Tüm Projeleri Gör',
        refresh: 'Yenile',
        just_now: 'Az önce',
        running_short: 'çalışıyor'
    },

    en: {
        nav_dashboard: 'Dashboard',
        nav_projects: 'Projects',
        nav_favorites: 'Favorites',
        nav_recent: 'Recent',
        nav_settings: 'Settings',

        new_project: 'New Project',
        add_project: 'Add Project',
        remove_project: 'Remove Project',
        run_project: 'Run Project',
        stop_project: 'Stop Project',
        restart_project: 'Restart Project',
        open_preview: 'Open Preview',
        open_in_browser: 'Open in Browser',

        status_active: 'Active Project',
        status_selected: 'Selected Project',
        status_running: 'Running',
        status_stopped: 'Stopped',
        status_starting: 'Starting',
        status_stopping: 'Stopping',
        status_not_running: 'Not running',

        focus_mode: 'Focus Mode',
        focus_mode_desc: 'Only one project runs at a time',
        auto_stop: 'Auto Stop',
        auto_stop_desc: 'Stop projects when switching',

        tab_logs: 'Logs',
        tab_terminal: 'Terminal',
        tab_status: 'Status',
        clear: 'Clear',
        no_logs: 'No logs yet.',
        no_logs_hint: 'Start the project to see live output.',

        empty_projects_title: 'No projects yet',
        empty_projects_sub: 'Projects you add will show up here.',
        hero_empty_title: 'Add your <em>first</em> project',
        hero_empty_sub: 'Point LocalHub to a folder and it detects the framework, port and run command automatically.',

        framework: 'Framework',
        command: 'Command',
        port: 'Port',
        pid: 'PID',
        uptime: 'Uptime',
        memory: 'Memory',
        auto_detected: 'auto-detected',

        system: 'SYSTEM',
        cpu: 'CPU',
        ram: 'RAM',
        disk: 'Disk',

        settings_title: 'Settings',
        language: 'Language',
        theme: 'Theme',
        theme_dark: 'Dark',
        theme_light: 'Light',

        project_added: 'Project added',
        project_removed: 'Project removed',
        project_started: 'Project started',
        project_stopped: 'Project stopped',
        focus_stopped: '[!] Focus Mode: stopping this project to free resources',
        process_terminated: '■ Process terminated by user',
        port_conflict: 'Port conflict: {port} is in use',

        name_required: 'Project name is required',
        path_required: 'Folder path is required',
        path_not_exist: 'Folder does not exist',

        developer: 'Developer',
        welcome_back: 'Welcome back, {name}',
        subtitle: 'Run your local projects with ease.',

        modal_title: 'Add <em>project</em>',
        modal_name_label: 'Project name',
        modal_name_placeholder: 'e.g. My Awesome App',
        modal_path_label: 'Folder path',
        modal_framework_label: 'Framework',
        auto_detect: 'Auto-detect',
        cancel: 'Cancel',
        add: 'Add Project',

        search_placeholder: 'Search projects...',
        no_results: 'No projects match "{q}".',

        your_projects: 'Your Projects',
        view_all: 'View All Projects',
        refresh: 'Refresh',
        just_now: 'Just now',
        running_short: 'running'
    },

    ru: {
        nav_dashboard: 'Панель',
        nav_projects: 'Проекты',
        nav_favorites: 'Избранное',
        nav_recent: 'Недавние',
        nav_settings: 'Настройки',

        new_project: 'Новый проект',
        add_project: 'Добавить проект',
        run_project: 'Запустить проект',
        stop_project: 'Остановить проект',

        status_active: 'Активный проект',
        status_running: 'Работает',
        status_stopped: 'Остановлен',

        focus_mode: 'Режим фокуса',
        focus_mode_desc: 'Только один проект работает одновременно',
        auto_stop: 'Автоостановка',
        auto_stop_desc: 'Останавливать проекты при переключении',

        tab_logs: 'Логи',
        tab_terminal: 'Терминал',
        tab_status: 'Статус',
        clear: 'Очистить',
        no_logs: 'Логов пока нет.',
        no_logs_hint: 'Запустите проект, чтобы увидеть вывод.',

        empty_projects_title: 'Проектов пока нет',
        empty_projects_sub: 'Добавленные проекты появятся здесь.',
        hero_empty_title: 'Добавьте <em>первый</em> проект',
        hero_empty_sub: 'Укажите LocalHub папку, и он автоматически определит фреймворк, порт и команду запуска.',

        framework: 'Фреймворк',
        command: 'Команда',
        port: 'Порт',
        pid: 'PID',
        uptime: 'Время работы',
        memory: 'Память',
        auto_detected: 'автоопределение',

        system: 'СИСТЕМА',
        cpu: 'CPU',
        ram: 'RAM',
        disk: 'Диск',

        settings_title: 'Настройки',
        language: 'Язык',
        theme: 'Тема',
        theme_dark: 'Тёмная',
        theme_light: 'Светлая',

        project_added: 'Проект добавлен',
        project_started: 'Проект запущен',
        project_stopped: 'Проект остановлен',

        developer: 'Разработчик',
        welcome_back: 'S vozvrasheniyem, {name}',
        subtitle: 'Запускайте локальные проекты в один клик.',

        modal_title: '<em>Добавить</em> проект',
        modal_name_label: 'Название проекта',
        modal_name_placeholder: 'напр. Мое приложение',
        modal_path_label: 'Путь к папке',
        modal_framework_label: 'Фреймворк',
        auto_detect: 'Авто',
        cancel: 'Отмена',
        add: 'Добавить проект',

        search_placeholder: 'Поиск проектов...',
        your_projects: 'Ваши проекты',
        view_all: 'Все проекты',
        refresh: 'Обновить',
        just_now: 'Только что',
        running_short: 'работает'
    },

    de: {
        nav_dashboard: 'Dashboard',
        nav_projects: 'Projekte',
        nav_favorites: 'Favoriten',
        nav_recent: 'Kürzlich',
        nav_settings: 'Einstellungen',

        new_project: 'Neues Projekt',
        add_project: 'Projekt hinzufügen',
        run_project: 'Projekt starten',
        stop_project: 'Projekt stoppen',

        status_active: 'Aktives Projekt',
        status_running: 'Läuft',
        status_stopped: 'Gestoppt',

        focus_mode: 'Fokus-Modus',
        focus_mode_desc: 'Nur ein Projekt läuft gleichzeitig',
        auto_stop: 'Auto-Stopp',
        auto_stop_desc: 'Projekte beim Wechseln stoppen',

        tab_logs: 'Protokolle',
        tab_terminal: 'Terminal',
        tab_status: 'Status',
        clear: 'Löschen',
        no_logs: 'Noch keine Protokolle.',
        no_logs_hint: 'Starten Sie das Projekt, um die Ausgabe zu sehen.',

        empty_projects_title: 'Noch keine Projekte',
        empty_projects_sub: 'Hinzugefügte Projekte erscheinen hier.',
        hero_empty_title: 'Fügen Sie Ihr <em>erstes</em> Projekt hinzu',
        hero_empty_sub: 'Zeigen Sie LocalHub auf einen Ordner, und es erkennt automatisch Framework, Port und Startbefehl.',

        framework: 'Framework',
        command: 'Befehl',
        port: 'Port',
        pid: 'PID',
        uptime: 'Laufzeit',
        memory: 'Speicher',
        auto_detected: 'auto-erkannt',

        system: 'SYSTEM',
        cpu: 'CPU',
        ram: 'RAM',
        disk: 'Festplatte',

        settings_title: 'Einstellungen',
        language: 'Sprache',
        theme: 'Design',
        theme_dark: 'Dunkel',
        theme_light: 'Hell',

        project_added: 'Projekt hinzugefügt',
        project_started: 'Projekt gestartet',
        project_stopped: 'Projekt gestoppt',

        developer: 'Entwickler',
        welcome_back: 'Willkommen zuruck, {name}',
        subtitle: 'Führen Sie Ihre lokalen Projekte mit Leichtigkeit aus.',

        modal_title: '<em>Projekt</em> hinzufügen',
        modal_name_label: 'Projektname',
        modal_name_placeholder: 'z.B. Meine tolle App',
        modal_path_label: 'Ordnerpfad',
        modal_framework_label: 'Framework',
        auto_detect: 'Auto',
        cancel: 'Abbrechen',
        add: 'Projekt hinzufügen',

        search_placeholder: 'Projekte suchen...',
        your_projects: 'Ihre Projekte',
        view_all: 'Alle Projekte anzeigen',
        refresh: 'Aktualisieren',
        just_now: 'Gerade eben',
        running_short: 'läuft'
    },

    fr: {
        nav_dashboard: 'Tableau de bord',
        nav_projects: 'Projets',
        nav_favorites: 'Favoris',
        nav_recent: 'Récents',
        nav_settings: 'Paramètres',

        new_project: 'Nouveau projet',
        add_project: 'Ajouter un projet',
        run_project: 'Lancer le projet',
        stop_project: 'Arrêter le projet',

        status_active: 'Projet actif',
        status_running: 'En cours',
        status_stopped: 'Arrêté',

        focus_mode: 'Mode Focus',
        focus_mode_desc: 'Un seul projet s\'exécute à la fois',
        auto_stop: 'Arrêt auto',
        auto_stop_desc: 'Arrêter les projets en changeant',

        tab_logs: 'Journaux',
        tab_terminal: 'Terminal',
        tab_status: 'Statut',
        clear: 'Effacer',
        no_logs: 'Pas encore de journaux.',
        no_logs_hint: 'Démarrez le projet pour voir la sortie.',

        empty_projects_title: 'Pas encore de projets',
        empty_projects_sub: 'Les projets ajoutés apparaîtront ici.',
        hero_empty_title: 'Ajoutez votre <em>premier</em> projet',
        hero_empty_sub: 'Pointez LocalHub vers un dossier et il détectera automatiquement le framework, le port et la commande de lancement.',

        framework: 'Framework',
        command: 'Commande',
        port: 'Port',
        pid: 'PID',
        uptime: 'Durée',
        memory: 'Mémoire',
        auto_detected: 'auto-détecté',

        system: 'SYSTÈME',
        cpu: 'CPU',
        ram: 'RAM',
        disk: 'Disque',

        settings_title: 'Paramètres',
        language: 'Langue',
        theme: 'Thème',
        theme_dark: 'Sombre',
        theme_light: 'Clair',

        project_added: 'Projet ajouté',
        project_started: 'Projet démarré',
        project_stopped: 'Projet arrêté',

        developer: 'Développeur',
        welcome_back: 'Bienvenue, {name}',
        subtitle: 'Exécutez vos projets locaux facilement.',

        modal_title: '<em>Ajouter</em> un projet',
        modal_name_label: 'Nom du projet',
        modal_name_placeholder: 'ex. Mon app awesome',
        modal_path_label: 'Chemin du dossier',
        modal_framework_label: 'Framework',
        auto_detect: 'Auto',
        cancel: 'Annuler',
        add: 'Ajouter le projet',

        search_placeholder: 'Rechercher des projets...',
        your_projects: 'Vos projets',
        view_all: 'Voir tous les projets',
        refresh: 'Actualiser',
        just_now: 'À l\'instant',
        running_short: 'en cours'
    },

    zh: {
        nav_dashboard: '仪表板',
        nav_projects: '项目',
        nav_favorites: '收藏',
        nav_recent: '最近',
        nav_settings: '设置',

        new_project: '新建项目',
        add_project: '添加项目',
        run_project: '运行项目',
        stop_project: '停止项目',

        status_active: '活动项目',
        status_running: '运行中',
        status_stopped: '已停止',

        focus_mode: '专注模式',
        focus_mode_desc: '同时只运行一个项目',
        auto_stop: '自动停止',
        auto_stop_desc: '切换时停止项目',

        tab_logs: '日志',
        tab_terminal: '终端',
        tab_status: '状态',
        clear: '清除',
        no_logs: '暂无日志',
        no_logs_hint: '启动项目以查看输出',

        empty_projects_title: '暂无项目',
        empty_projects_sub: '添加的项目将显示在这里',
        hero_empty_title: '添加您的<em>第一个</em>项目',
        hero_empty_sub: '将 LocalHub 指向一个文件夹，它会自动检测框架、端口和运行命令',

        framework: '框架',
        command: '命令',
        port: '端口',
        pid: 'PID',
        uptime: '运行时长',
        memory: '内存',
        auto_detected: '自动检测',

        system: '系统',
        cpu: 'CPU',
        ram: '内存',
        disk: '磁盘',

        settings_title: '设置',
        language: '语言',
        theme: '主题',
        theme_dark: '深色',
        theme_light: '浅色',

        project_added: '项目已添加',
        project_started: '项目已启动',
        project_stopped: '项目已停止',

        developer: '开发者',
        welcome_back: 'Huan ying hui lai, {name}',
        subtitle: '轻松运行您的本地项目',

        modal_title: '<em>添加</em>项目',
        modal_name_label: '项目名称',
        modal_name_placeholder: '例如：我的应用',
        modal_path_label: '文件夹路径',
        modal_framework_label: '框架',
        auto_detect: '自动',
        cancel: '取消',
        add: '添加项目',

        search_placeholder: '搜索项目...',
        your_projects: '您的项目',
        view_all: '查看所有项目',
        refresh: '刷新',
        just_now: '刚刚',
        running_short: '运行中'
    },

    ja: {
        nav_dashboard: 'ダッシュボード',
        nav_projects: 'プロジェクト',
        nav_favorites: 'お気に入り',
        nav_recent: '最近',
        nav_settings: '設定',

        new_project: '新規プロジェクト',
        add_project: 'プロジェクトを追加',
        run_project: 'プロジェクトを実行',
        stop_project: 'プロジェクトを停止',

        status_active: 'アクティブプロジェクト',
        status_running: '実行中',
        status_stopped: '停止',

        focus_mode: 'フォーカスモード',
        focus_mode_desc: '同時に1つのプロジェクトのみ実行',
        auto_stop: '自動停止',
        auto_stop_desc: '切り替え時にプロジェクトを停止',

        tab_logs: 'ログ',
        tab_terminal: 'ターミナル',
        tab_status: 'ステータス',
        clear: 'クリア',
        no_logs: 'ログはまだありません',
        no_logs_hint: 'プロジェクトを起動して出力を表示',

        empty_projects_title: 'プロジェクトがありません',
        empty_projects_sub: '追加したプロジェクトがここに表示されます',
        hero_empty_title: '<em>最初</em>のプロジェクトを追加',
        hero_empty_sub: 'LocalHubをフォルダにポイントすると、フレームワーク、ポート、実行コマンドを自動検出',

        framework: 'フレームワーク',
        command: 'コマンド',
        port: 'ポート',
        pid: 'PID',
        uptime: '稼働時間',
        memory: 'メモリ',
        auto_detected: '自動検出',

        system: 'システム',
        cpu: 'CPU',
        ram: 'RAM',
        disk: 'ディスク',

        settings_title: '設定',
        language: '言語',
        theme: 'テーマ',
        theme_dark: 'ダーク',
        theme_light: 'ライト',

        project_added: 'プロジェクトが追加されました',
        project_started: 'プロジェクトが起動しました',
        project_stopped: 'プロジェクトが停止しました',

        developer: '開発者',
        welcome_back: 'Okaeri nasai, {name}',
        subtitle: 'ローカルプロジェクトを簡単に実行',

        modal_title: 'プロジェクトを<em>追加</em>',
        modal_name_label: 'プロジェクト名',
        modal_name_placeholder: '例：マイアプリ',
        modal_path_label: 'フォルダパス',
        modal_framework_label: 'フレームワーク',
        auto_detect: '自動',
        cancel: 'キャンセル',
        add: 'プロジェクトを追加',

        search_placeholder: 'プロジェクトを検索...',
        your_projects: 'あなたのプロジェクト',
        view_all: 'すべてのプロジェクトを表示',
        refresh: '更新',
        just_now: 'たった今',
        running_short: '実行中'
    },

    es: {
        nav_dashboard: 'Panel',
        nav_projects: 'Proyectos',
        nav_favorites: 'Favoritos',
        nav_recent: 'Recientes',
        nav_settings: 'Configuración',

        new_project: 'Nuevo proyecto',
        add_project: 'Añadir proyecto',
        run_project: 'Ejecutar proyecto',
        stop_project: 'Detener proyecto',

        status_active: 'Proyecto activo',
        status_running: 'Ejecutando',
        status_stopped: 'Detenido',

        focus_mode: 'Modo enfoque',
        focus_mode_desc: 'Solo un proyecto se ejecuta a la vez',
        auto_stop: 'Auto-detener',
        auto_stop_desc: 'Detener proyectos al cambiar',

        tab_logs: 'Registros',
        tab_terminal: 'Terminal',
        tab_status: 'Estado',
        clear: 'Limpiar',
        no_logs: 'Sin registros aún',
        no_logs_hint: 'Inicia el proyecto para ver la salida',

        empty_projects_title: 'Sin proyectos aún',
        empty_projects_sub: 'Los proyectos que añadas aparecerán aquí',
        hero_empty_title: 'Añade tu <em>primer</em> proyecto',
        hero_empty_sub: 'Apunta LocalHub a una carpeta y detectará automáticamente el framework, puerto y comando',

        framework: 'Framework',
        command: 'Comando',
        port: 'Puerto',
        pid: 'PID',
        uptime: 'Tiempo',
        memory: 'Memoria',
        auto_detected: 'auto-detectado',

        system: 'SISTEMA',
        cpu: 'CPU',
        ram: 'RAM',
        disk: 'Disco',

        settings_title: 'Configuración',
        language: 'Idioma',
        theme: 'Tema',
        theme_dark: 'Oscuro',
        theme_light: 'Claro',

        project_added: 'Proyecto añadido',
        project_started: 'Proyecto iniciado',
        project_stopped: 'Proyecto detenido',

        developer: 'Desarrollador',
        welcome_back: 'Bienvenido de nuevo, {name}',
        subtitle: 'Ejecuta tus proyectos locales con facilidad',

        modal_title: '<em>Añadir</em> proyecto',
        modal_name_label: 'Nombre del proyecto',
        modal_name_placeholder: 'ej. Mi app increíble',
        modal_path_label: 'Ruta de carpeta',
        modal_framework_label: 'Framework',
        auto_detect: 'Auto',
        cancel: 'Cancelar',
        add: 'Añadir proyecto',

        search_placeholder: 'Buscar proyectos...',
        your_projects: 'Tus proyectos',
        view_all: 'Ver todos los proyectos',
        refresh: 'Actualizar',
        just_now: 'Ahora mismo',
        running_short: 'ejecutando'
    },

    ko: {
        nav_dashboard: '대시보드',
        nav_projects: '프로젝트',
        nav_favorites: '즐겨찾기',
        nav_recent: '최근',
        nav_settings: '설정',

        new_project: '새 프로젝트',
        add_project: '프로젝트 추가',
        run_project: '프로젝트 실행',
        stop_project: '프로젝트 중지',

        status_active: '활성 프로젝트',
        status_running: '실행 중',
        status_stopped: '중지됨',

        focus_mode: '집중 모드',
        focus_mode_desc: '한 번에 하나의 프로젝트만 실행',
        auto_stop: '자동 중지',
        auto_stop_desc: '전환 시 프로젝트 중지',

        tab_logs: '로그',
        tab_terminal: '터미널',
        tab_status: '상태',
        clear: '지우기',
        no_logs: '아직 로그가 없습니다',
        no_logs_hint: '출력을 보려면 프로젝트 시작',

        empty_projects_title: '프로젝트가 없습니다',
        empty_projects_sub: '추가한 프로젝트가 여기에 표시됩니다',
        hero_empty_title: '<em>첫 번째</em> 프로젝트 추가',
        hero_empty_sub: 'LocalHub을 폴더로 지정하면 프레임워크, 포트, 실행 명령 자동 감지',

        framework: '프레임워크',
        command: '명령어',
        port: '포트',
        pid: 'PID',
        uptime: '실행 시간',
        memory: '메모리',
        auto_detected: '자동 감지',

        system: '시스템',
        cpu: 'CPU',
        ram: 'RAM',
        disk: '디스크',

        settings_title: '설정',
        language: '언어',
        theme: '테마',
        theme_dark: '다크',
        theme_light: '라이트',

        project_added: '프로젝트 추가됨',
        project_started: '프로젝트 시작됨',
        project_stopped: '프로젝트 중지됨',

        developer: '개발자',
        welcome_back: 'Dolyeo wass-eum, {name}',
        subtitle: '로컬 프로젝트를 쉽게 실행하세요',

        modal_title: '프로젝트 <em>추가</em>',
        modal_name_label: '프로젝트 이름',
        modal_name_placeholder: '예: 내 앱',
        modal_path_label: '폴더 경로',
        modal_framework_label: '프레임워크',
        auto_detect: '자동',
        cancel: '취소',
        add: '프로젝트 추가',

        search_placeholder: '프로젝트 검색...',
        your_projects: '내 프로젝트',
        view_all: '모든 프로젝트 보기',
        refresh: '새로고침',
        just_now: '방금',
        running_short: '실행 중'
    },

    ar: {
        nav_dashboard: 'لوحة التحكم',
        nav_projects: 'المشاريع',
        nav_favorites: 'المفضلة',
        nav_recent: 'الأخيرة',
        nav_settings: 'الإعدادات',

        new_project: 'مشروع جديد',
        add_project: 'إضافة مشروع',
        run_project: 'تشغيل المشروع',
        stop_project: 'إيقاف المشروع',

        status_active: 'المشروع النشط',
        status_running: 'قيد التشغيل',
        status_stopped: 'متوقف',

        focus_mode: 'وضع التركيز',
        focus_mode_desc: 'مشروع واحد فقط يعمل في وقت واحد',
        auto_stop: 'إيقاف تلقائي',
        auto_stop_desc: 'إيقاف المشاريع عند التبديل',

        tab_logs: 'السجلات',
        tab_terminal: 'الطرفية',
        tab_status: 'الحالة',
        clear: 'مسح',
        no_logs: 'لا توجد سجلات بعد',
        no_logs_hint: 'ابدأ المشروع لرؤية الإخراج',

        empty_projects_title: 'لا توجد مشاريع بعد',
        empty_projects_sub: 'ستظهر المشاريع المضافة هنا',
        hero_empty_title: 'أضف <em>أول</em> مشروع',
        hero_empty_sub: 'وجّه LocalHub إلى مجلد وسيكتشف تلقائيًا الإطار والمنفذ وأمر التشغيل',

        framework: 'الإطار',
        command: 'الأمر',
        port: 'المنفذ',
        pid: 'معرف العملية',
        uptime: 'وقت التشغيل',
        memory: 'الذاكرة',
        auto_detected: 'اكتشاف تلقائي',

        system: 'النظام',
        cpu: 'المعالج',
        ram: 'الذاكرة',
        disk: 'القرص',

        settings_title: 'الإعدادات',
        language: 'اللغة',
        theme: 'المظهر',
        theme_dark: 'داكن',
        theme_light: 'فاتح',

        project_added: 'تمت إضافة المشروع',
        project_started: 'تم بدء المشروع',
        project_stopped: 'تم إيقاف المشروع',

        developer: 'مطور',
        welcome_back: 'Marhaban bawatak, {name}',
        subtitle: 'شغّل مشاريعك المحلية بسهولة',

        modal_title: '<em>إضافة</em> مشروع',
        modal_name_label: 'اسم المشروع',
        modal_name_placeholder: 'مثال: تطبيقي الرائع',
        modal_path_label: 'مسار المجلد',
        modal_framework_label: 'الإطار',
        auto_detect: 'تلقائي',
        cancel: 'إلغاء',
        add: 'إضافة المشروع',

        search_placeholder: 'البحث في المشاريع...',
        your_projects: 'مشاريعك',
        view_all: 'عرض كل المشاريع',
        refresh: 'تحديث',
        just_now: 'الآن',
        running_short: 'قيد التشغيل'
    },

    pt: {
        nav_dashboard: 'Painel',
        nav_projects: 'Projetos',
        nav_favorites: 'Favoritos',
        nav_recent: 'Recentes',
        nav_settings: 'Configurações',

        new_project: 'Novo projeto',
        add_project: 'Adicionar projeto',
        run_project: 'Executar projeto',
        stop_project: 'Parar projeto',

        status_active: 'Projeto ativo',
        status_running: 'Executando',
        status_stopped: 'Parado',

        focus_mode: 'Modo foco',
        focus_mode_desc: 'Apenas um projeto executa por vez',
        auto_stop: 'Auto-parar',
        auto_stop_desc: 'Parar projetos ao trocar',

        tab_logs: 'Logs',
        tab_terminal: 'Terminal',
        tab_status: 'Status',
        clear: 'Limpar',
        no_logs: 'Sem logs ainda',
        no_logs_hint: 'Inicie o projeto para ver a saída',

        empty_projects_title: 'Nenhum projeto ainda',
        empty_projects_sub: 'Projetos adicionados aparecerão aqui',
        hero_empty_title: 'Adicione seu <em>primeiro</em> projeto',
        hero_empty_sub: 'Aponte o LocalHub para uma pasta e ele detectará automaticamente o framework, porta e comando',

        framework: 'Framework',
        command: 'Comando',
        port: 'Porta',
        pid: 'PID',
        uptime: 'Tempo',
        memory: 'Memória',
        auto_detected: 'auto-detectado',

        system: 'SISTEMA',
        cpu: 'CPU',
        ram: 'RAM',
        disk: 'Disco',

        settings_title: 'Configurações',
        language: 'Idioma',
        theme: 'Tema',
        theme_dark: 'Escuro',
        theme_light: 'Claro',

        project_added: 'Projeto adicionado',
        project_started: 'Projeto iniciado',
        project_stopped: 'Projeto parado',

        developer: 'Desenvolvedor',
        welcome_back: 'Bem-vindo de volta, {name}',
        subtitle: 'Execute seus projetos locais com facilidade',

        modal_title: '<em>Adicionar</em> projeto',
        modal_name_label: 'Nome do projeto',
        modal_name_placeholder: 'ex. Meu app incrível',
        modal_path_label: 'Caminho da pasta',
        modal_framework_label: 'Framework',
        auto_detect: 'Auto',
        cancel: 'Cancelar',
        add: 'Adicionar projeto',

        search_placeholder: 'Pesquisar projetos...',
        your_projects: 'Seus projetos',
        view_all: 'Ver todos os projetos',
        refresh: 'Atualizar',
        just_now: 'Agora mesmo',
        running_short: 'executando'
    },

    hi: {
        nav_dashboard: 'डैशबोर्ड',
        nav_projects: 'प्रोजेक्ट्स',
        nav_favorites: 'पसंदीदा',
        nav_recent: 'हालिया',
        nav_settings: 'सेटिंग्स',

        new_project: 'नया प्रोजेक्ट',
        add_project: 'प्रोजेक्ट जोड़ें',
        run_project: 'प्रोजेक्ट चलाएं',
        stop_project: 'प्रोजेक्ट रोकें',

        status_active: 'सक्रिय प्रोजेक्ट',
        status_running: 'चल रहा है',
        status_stopped: 'रुका हुआ',

        focus_mode: 'फोकस मोड',
        focus_mode_desc: 'एक समय में केवल एक प्रोजेक्ट चलता है',
        auto_stop: 'ऑटो स्टॉप',
        auto_stop_desc: 'स्विच करते समय प्रोजेक्ट रोकें',

        tab_logs: 'लॉग्स',
        tab_terminal: 'टर्मिनल',
        tab_status: 'स्थिति',
        clear: 'साफ करें',
        no_logs: 'अभी तक कोई लॉग नहीं',
        no_logs_hint: 'आउटपुट देखने के लिए प्रोजेक्ट शुरू करें',

        empty_projects_title: 'अभी कोई प्रोजेक्ट नहीं',
        empty_projects_sub: 'आपके जोड़े गए प्रोजेक्ट यहां दिखाई देंगे',
        hero_empty_title: 'अपना <em>पहला</em> प्रोजेक्ट जोड़ें',
        hero_empty_sub: 'LocalHub को एक फोल्डर पर इंगित करें और यह स्वचालित रूप से फ्रेमवर्क, पोर्ट और रन कमांड का पता लगाएगा',

        framework: 'फ्रेमवर्क',
        command: 'कमांड',
        port: 'पोर्ट',
        pid: 'PID',
        uptime: 'अपटाइम',
        memory: 'मेमोरी',
        auto_detected: 'ऑटो-डिटेक्ट',

        system: 'सिस्टम',
        cpu: 'CPU',
        ram: 'RAM',
        disk: 'डिस्क',

        settings_title: 'सेटिंग्स',
        language: 'भाषा',
        theme: 'थीम',
        theme_dark: 'डार्क',
        theme_light: 'लाइट',

        project_added: 'प्रोजेक्ट जोड़ा गया',
        project_started: 'प्रोजेक्ट शुरू हुआ',
        project_stopped: 'प्रोजेक्ट रुका',

        developer: 'डेवलपर',
        welcome_back: 'Vapasi par svagat hai, {name}',
        subtitle: 'अपने लोकल प्रोजेक्ट्स को आसानी से चलाएं',

        modal_title: 'प्रोजेक्ट <em>जोड़ें</em>',
        modal_name_label: 'प्रोजेक्ट का नाम',
        modal_name_placeholder: 'उदा. मेरा ऐप',
        modal_path_label: 'फोल्डर पथ',
        modal_framework_label: 'फ्रेमवर्क',
        auto_detect: 'ऑटो',
        cancel: 'रद्द करें',
        add: 'प्रोजेक्ट जोड़ें',

        search_placeholder: 'प्रोजेक्ट खोजें...',
        your_projects: 'आपके प्रोजेक्ट्स',
        view_all: 'सभी प्रोजेक्ट देखें',
        refresh: 'रिफ्रेश',
        just_now: 'अभी',
        running_short: 'चल रहा है'
    }
};

// RTL languages
const RTL_LANGUAGES = ['ar'];

// Language metadata
const LANGUAGES = [
    { code: 'tr', name: 'Türkçe', nativeName: 'Türkçe', dir: 'ltr' },
    { code: 'en', name: 'English', nativeName: 'English', dir: 'ltr' },
    { code: 'ru', name: 'Russian', nativeName: 'Русский', dir: 'ltr' },
    { code: 'de', name: 'German', nativeName: 'Deutsch', dir: 'ltr' },
    { code: 'fr', name: 'French', nativeName: 'Français', dir: 'ltr' },
    { code: 'zh', name: 'Chinese', nativeName: '中文', dir: 'ltr' },
    { code: 'ja', name: 'Japanese', nativeName: '日本語', dir: 'ltr' },
    { code: 'es', name: 'Spanish', nativeName: 'Español', dir: 'ltr' },
    { code: 'ko', name: 'Korean', nativeName: '한국어', dir: 'ltr' },
    { code: 'ar', name: 'Arabic', nativeName: 'العربية', dir: 'rtl' },
    { code: 'pt', name: 'Portuguese', nativeName: 'Português', dir: 'ltr' },
    { code: 'hi', name: 'Hindi', nativeName: 'हिन्दी', dir: 'ltr' }
];

/**
 * Get translation
 * @param {string} key - Translation key
 * @param {string} lang - Language code
 * @param {Object} params - Parameters for interpolation
 * @returns {string} Translated string
 */
function t(key, lang = 'en', params = {}) {
    const translation = translations[lang]?.[key] || translations['en']?.[key] || key;

    // Interpolate parameters
    return translation.replace(/\{(\w+)\}/g, (match, param) => {
        return params[param] !== undefined ? params[param] : match;
    });
}

/**
 * Get all translations for a language
 * @param {string} lang - Language code
 * @returns {Object} All translations
 */
function getAll(lang = 'en') {
    return translations[lang] || translations['en'] || {};
}

/**
 * Get supported languages
 * @returns {Array} Language list
 */
function getLanguages() {
    return LANGUAGES;
}

/**
 * Check if language is RTL
 * @param {string} lang - Language code
 * @returns {boolean}
 */
function isRTL(lang) {
    return RTL_LANGUAGES.includes(lang);
}

/**
 * Get language direction
 * @param {string} lang - Language code
 * @returns {string} 'ltr' or 'rtl'
 */
function getDir(lang) {
    return isRTL(lang) ? 'rtl' : 'ltr';
}

module.exports = {
    t,
    getAll,
    getLanguages,
    isRTL,
    getDir,
    translations,
    LANGUAGES,
    RTL_LANGUAGES
};
