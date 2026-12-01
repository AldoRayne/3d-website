# Digital World: спільний світ

Невеликий Node-сервіс, через який гравці на одному острові бачать один одного. Він лише пересилає повідомлення між гравцями однієї кімнати. Стан тримається в пам'яті, у базу нічого не пишеться. Після рестарту клієнти самі перепідключаються й заново надсилають аватар і позицію.

Якщо сервіс не запущено або вимкнено, світ працює, як раніше, кожен гравець бачить лише себе.

## Кімнати й доступ

Кімната — це острів, чия розкладка будинків зараз застосована до світу:

| Хто | Кімната |
|---|---|
| Гість без входу | `public`, спільний острів |
| Користувач у себе | `island:<userId>`, власний острів |
| Гість за запрошенням `?island=<код>` | `island:<id господаря>` |
| Будь-хто на відкритому острові `?island=<userId>` | `island:<id господаря>` |
| Адміністратор через «Відвідати» (`?visit`) | `island:<id користувача>` |

Хто куди має доступ, вирішує WordPress (`includes/realtime.php`):

- Запрошення — user meta `dw_island_invite`, 16 символів. `POST /invite` видає нове посилання, і старе перестає діяти, `DELETE /invite` його скасовує.
- Відкритий острів — user meta `dw_island_open = '1'`, вмикається перемикачем на сторінці «Острови» в книзі (`PUT /islands`). Такий острів пускає будь-кого, зокрема гостей без входу.
- `POST /wp-json/digital-world/v1/realtime/token {room, invite}` перевіряє доступ і видає токен `base64url({room, uid, name, exp}).HMAC-SHA256` на 60 секунд. Сервіс перевіряє підпис спільним секретом і більше нічого про користувачів не знає.

Над гравцями показується `display_name`. Гостям без входу сервер дає ім'я «Гість N» з першим вільним номером у кімнаті.

## Налаштування

У `wp-config-local.php`:

```php
if ( is_file( __DIR__ . '/wp-config-tunnel.php' ) ) {
	require __DIR__ . '/wp-config-tunnel.php';                // див. «Тунель для телефона»
}
defined( 'WP_HOME' ) || define( 'WP_HOME', 'http://localhost' );

defined( 'DIGITAL_WORLD_REALTIME_URL' ) || define( 'DIGITAL_WORLD_REALTIME_URL', 'ws://localhost:8787' );
// на сервері: 'wss://SITE/dw-realtime'
define( 'DIGITAL_WORLD_REALTIME_SECRET', '...' );            // openssl rand -hex 32
```

У `realtime/.env` (не в git):

```
DW_REALTIME_SECRET=той самий секрет
DW_REALTIME_ORIGINS=http://localhost
```

Порожній URL або секрет коротший за 32 символи вимикає спільний світ.

Змінні `.env`:

| Змінна | За замовчуванням | |
|---|---|---|
| `DW_REALTIME_SECRET` | — | обов'язкова, ≥ 32 символи, інакше сервіс не стартує |
| `DW_REALTIME_ORIGINS` | порожньо = будь-який | список Origin через кому |
| `DW_REALTIME_PORT` | `8787` | |
| `DW_REALTIME_HOST` | `127.0.0.1` | `0.0.0.0`, щоб підключатися з інших пристроїв у мережі |

Тека закрита від Apache через `.htaccess` (`Require all denied`), тож `.env` через веб не віддається.

## Локально

Потрібен Node 20.6+ (через `--env-file`).

```bash
cd realtime
npm install
npm start
```

Перевірка: `curl localhost:8787/health` → `{"ok":true,"rooms":0,"peers":0}`.

### З телефона в тій самій мережі

1. У `.env`: `DW_REALTIME_HOST=0.0.0.0`, у `DW_REALTIME_ORIGINS` додайте `http://<IP машини>`.
2. У `wp-config-local.php`: `WP_HOME` = `http://<IP машини>`, `DIGITAL_WORLD_REALTIME_URL` = `ws://<IP машини>:8787`.

### Тунель для телефона ззовні

Деякі можливості браузера (мікрофон, частина WebGL на мобільних) працюють лише через HTTPS. Скрипт `tunnel.sh` відкриває сайт і сервіс назовні через Cloudflare Quick Tunnel без реєстрації:

```bash
brew install cloudflared
./realtime/tunnel.sh
```

Скрипт:

1. піднімає два тунелі `*.trycloudflare.com`: на Apache (порт 80) і на сервіс (8787);
2. пише `wp-config-tunnel.php` (у `.gitignore`), де для хоста тунелю задає `WP_HOME`, `HTTPS=on` і `DIGITAL_WORLD_REALTIME_URL = wss://...`. Звичайні запити з локальної мережі цей файл не зачіпає;
3. додає адресу тунелю в `DW_REALTIME_ORIGINS` і перезапускає сервіс;
4. друкує посилання для телефона.

Ctrl+C закриває тунелі, видаляє `wp-config-tunnel.php` і повертає `.env` до LAN-налаштувань. Адреси LAN-origin задані на початку скрипта (`LAN_ORIGINS`), за потреби змініть IP там. Посилання щоразу нове.

## На сервері (Ubuntu + Apache)

1. Node 20.6+: `sudo apt install nodejs npm`, далі `cd realtime && npm ci --omit=dev`.
2. `realtime/.env`: `DW_REALTIME_ORIGINS=https://SITE`, права `chmod 600`.
3. systemd: `/etc/systemd/system/dw-realtime.service`

   ```ini
   [Unit]
   Description=Digital World realtime
   After=network.target

   [Service]
   WorkingDirectory=/var/www/SITE/realtime
   EnvironmentFile=/var/www/SITE/realtime/.env
   ExecStart=/usr/bin/node server.mjs
   Restart=always
   User=www-data

   [Install]
   WantedBy=multi-user.target
   ```

   ```bash
   sudo systemctl daemon-reload && sudo systemctl enable --now dw-realtime
   ```

4. Apache проксі (у `<VirtualHost *:443>` сайту):

   ```apache
   ProxyPass        /dw-realtime ws://127.0.0.1:8787/
   ProxyPassReverse /dw-realtime ws://127.0.0.1:8787/
   ```

   ```bash
   sudo a2enmod proxy proxy_http proxy_wstunnel && sudo systemctl reload apache2
   ```

5. У `wp-config-local.php` вкажіть `DIGITAL_WORLD_REALTIME_URL` = `wss://SITE/dw-realtime`.

Порт 8787 назовні не відкривайте: на сервері сервіс має слухати лише 127.0.0.1.

## Протокол

Підключення: `GET <URL>?token=<токен>` з upgrade на WebSocket. Невалідний або прострочений токен чи чужий Origin дають 403, повна кімната — 503.

Клієнт → сервер:

| Повідомлення | |
|---|---|
| `{t:'state', s:[x, z, heading, speed, inside]}` | позиція. Клієнт перевіряє раз на 100 мс і шле лише при зміні, плюс heartbeat раз на 3 с. `inside` — slug будинку, у якому гравець або чию книгу читає, інакше `''` |
| `{t:'avatar', avatar}` | відмінності аватара від стандартного, до 12 ключів |
| `{t:'layout', layout}` | розкладка будинків. Приймається лише від власника кімнати `island:<його id>` |

Сервер → клієнт: `welcome {id, peers}`, `join {peer}`, `leave {id}`, `state {id, s}`, `avatar {id, avatar}`, `layout {layout}`.

Сервер чистить вхідні дані: координати в межах ±200, швидкість ≤ 20, значення округлено до сотих, `inside` за шаблоном slug.

Як це виглядає в клієнті (`frontend/src/presence.ts`, `world/remotes.ts`):

- інші гравці плавно наздоганяють отриману позицію, при стрибку понад 6 одиниць переносяться одразу;
- хто в будинку чи читає, стоїть біля його дверей з написом «у «Назва»»;
- власник шле `layout` після кожної перебудови острова. Гість застосовує її, щойно вийде з будинку чи закриє книгу, і бачить підказку «Господар острова переставив будинки»;
- при обриві клієнт бере новий токен і перепідключається з паузою від 1 до 30 с.

Обмеження сервера: 30 гравців у кімнаті, 30 повідомлень на секунду від одного з'єднання, повідомлення до 4 КБ. З'єднання, яке не відповіло на ping за 15 с, закривається.

## Відомі обмеження

- Гість за запрошенням, який перейшов на звичайну сторінку WP і повернувся кнопкою Enter, потрапляє на свій острів або в `public`, а не на острів господаря.
- Книга островів у гостях недоступна, назад — кнопкою «Повернутися».
