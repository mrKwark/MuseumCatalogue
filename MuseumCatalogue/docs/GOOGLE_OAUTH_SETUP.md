# Настройка Google OAuth для Museum Catalogue

Интеграция использует серверный Authorization Code Flow с OpenID Connect. В браузере нет Google SDK, Client Secret или обработки ID Token. Google Maps API key к этой настройке отношения не имеет.

## 1. Подготовьте адрес приложения

Определите точный внешний origin: протокол, hostname и порт. Локальный пример для Vite:

```text
http://localhost:5173
```

Callback приложения имеет фиксированный путь:

```text
/api/auth/google/callback
```

Для приведённого локального адреса полный URI будет:

```text
http://localhost:5173/api/auth/google/callback
```

Используйте порт, который действительно указан при запуске Vite. `localhost` и `127.0.0.1` — разные адреса: не смешивайте их. В production необходим HTTPS.

## 2. Выберите Google Cloud project

Откройте [Google Cloud Console](https://console.cloud.google.com/). Создайте проект либо выберите проект, которым вы управляете. Дальнейшие настройки должны относиться именно к нему. Project ID и OAuth Client ID — разные значения.

## 3. Настройте Google Auth Platform

Откройте **Google Auth platform → Overview**. Для нового приложения выберите **Get started**. В **Branding** укажите Museum Catalogue, действительный адрес поддержки и контакт разработчика. Если Console требует домен, homepage или privacy policy, используйте принадлежащие вам домен и опубликованные страницы; не подставляйте несуществующие адреса.

В **Audience** выберите:

- **External** для публичного приложения, включая пользователей Gmail;
- **Internal** только для приложения внутри подходящей Google Workspace organization.

На время проверки оставьте тестовый режим и добавьте реальные тестовые Google-аккаунты в **Test users**, если этот раздел доступен для выбранной аудитории. Публикацию приложения выполняйте отдельно после проверки требований Google. Текущие разделы Console описаны в [Google Auth Platform Help](https://support.google.com/cloud/answer/15544987?hl=en).

## 4. Выберите минимальные scopes

В **Data Access** проверьте базовые OpenID Connect scopes: `openid`, `email`, `profile`. Console может показывать email/profile как `userinfo.email` / `userinfo.profile`. Backend уже запрашивает необходимые значения.

Доступ к Gmail, Drive, контактам и другим Google API этому приложению не требуется. Описание scopes и серверного входа: [Google OpenID Connect](https://developers.google.com/identity/openid-connect/openid-connect).

## 5. Создайте Web application client

В **Clients → Create client** выберите **Web application**, задайте понятное имя, например Museum Catalogue Development. Для development и production желательно использовать отдельные clients.

В **Authorized redirect URIs** добавьте точный callback из шага 1. Для production используйте ваш реальный HTTPS-домен с тем же путём. Схема, hostname, порт, путь и завершающий slash должны соответствовать конфигурации backend. Wildcard и произвольный путь возврата не используются.

**Authorized JavaScript origins** в данном серверном потоке не используются. Не создавайте вместо OAuth client API key или service account. Инструкция Google: [Create access credentials](https://developers.google.com/workspace/guides/create-credentials).

Сохраните выданные **Client ID** и **Client Secret** в защищённом месте. Если секрет недоступен, создайте новый средствами Console. Не отправляйте его в чат, Git или frontend.

## 6. Настройте сервер

В `.env.example` значения специально оставлены пустыми. В окружение сервера или локальный `.env` запишите выданные вам реальные значения:

- `GOOGLE_CLIENT_ID` — Client ID созданного Web application client;
- `GOOGLE_CLIENT_SECRET` — его Client Secret;
- `GOOGLE_REDIRECT_URI` — тот же полный callback, что в Authorized redirect URIs;
- `MUSEUM_APP_ORIGIN` — внешний origin приложения без пути; он должен совпадать с origin callback.

Не используйте префикс `VITE_`. `.env` исключён из Git. Значения, экспортированные в окружение, имеют приоритет над `.env`. Не добавляйте шаблонные credentials в рабочую конфигурацию.

При локальной проверке отдельно укажите `MUSEUM_DB_FILE`, направленный на временную или восстановленную базу v2. Не запускайте приложение против оригинальной базы до разрешённого развёртывания: обращение к старой базе инициирует подготовленную ранее миграцию.

Если TLS завершается на reverse proxy, сохраняйте внешний Host при передаче запроса backend. Публичные `GOOGLE_REDIRECT_URI` и `MUSEUM_APP_ORIGIN` остаются HTTPS; внутренний HTTP между proxy и Node допускается с этим Host. Не подменяйте их внутренним адресом backend.

Перезапустите сервер после настройки. Endpoint `/api/auth/google/status` возвращает только признаки доступности/связывания, а не credentials. Если настройка неполная или URI небезопасен, Google остаётся отключённым; email/password продолжают работать.

## 7. Проверьте вход на тестовой базе

1. Откройте приложение как Guest и выберите Sign in либо Register.
2. Нажмите **Continue with Google** и завершите выбор аккаунта Google.
3. Для нового email создаётся `registered_user` без локального пароля. Первый Google-пользователь не получает повышенных прав.
4. Проверьте выход и повторный вход: используется Google `sub`, роль не меняется.
5. Если email уже существует, приложение откажется автоматически объединять аккаунты. Войдите существующим способом и выполните явное связывание.

## 8. Проверьте связывание

1. Войдите в существующую учётную запись по email/password.
2. Выберите **Link Google account** под сведениями пользователя.
3. Подтвердите текущий локальный пароль и продолжите выбор Google-аккаунта.
4. После возврата проверьте сообщение об успешном связывании, прежнюю роль и работу обоих способов входа.

Подтверждение связано с текущей сессией и хешем пароля, действует не более десяти минут. Выход, истечение сессии или смена пароля делают незавершённое связывание недействительным. Для одной локальной учётной записи поддерживается один Google-аккаунт. Перенос уже связанного Google `sub` к другому пользователю запрещён. Удаление связи и восстановление забытых паролей в этот этап не входят.

## 9. Ошибки и ограничения

- **Google unavailable**: проверьте наличие всех трёх переменных, точный callback и совпадение origin; в production HTTP запрещён.
- **redirect_uri_mismatch**: сравните Google Console и `GOOGLE_REDIRECT_URI`, включая порт и slash. Проверьте, что выбран правильный client/project.
- **access_denied / отмена**: начните новую попытку или используйте email/password.
- **Account already exists**: войдите локально и используйте Link Google account.
- **Invalid/expired attempt**: начните заново в том же браузере. Callback нельзя повторять после ошибки; попытки одноразовые.
- **Rate limited**: дождитесь указанного времени, не отправляйте повторные запросы непрерывно.

Backend обращается только к фиксированным Google authorization, token и JWKS endpoints. Коды и токены не следует включать в access logs reverse proxy: для callback отключите запись query string; для остальных auth endpoints не журналируйте тела запросов и заголовки Cookie. Приложение не записывает эти значения в аудит. Обмен кода и ошибки Google описаны в [Web Server OAuth Guide](https://developers.google.com/identity/protocols/oauth2/web-server).

Проверки в репозитории используют временные SQLite-базы, RSA-ключи и имитацию ответов Google. Реальные Google credentials в них не нужны. После получения настоящих credentials потребуется отдельная проверка с Google на разрешённом тестовом окружении.
