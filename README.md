# YORU DISTRICT // Advanced Techwear E-Commerce SPA

![Vite](https://img.shields.io/badge/Vite-5.0-646CFF?style=for-the-badge&logo=vite&logoColor=white)
![JavaScript](https://img.shields.io/badge/JavaScript-ES6+-F7DF1E?style=for-the-badge&logo=javascript&logoColor=black)
![Three.js](https://img.shields.io/badge/Three.js-WebGL_3D-000000?style=for-the-badge&logo=threedotjs&logoColor=white)
![Supabase](https://img.shields.io/badge/Supabase-PostgreSQL_&_Auth-3ECF8E?style=for-the-badge&logo=supabase&logoColor=white)
![Playwright](https://img.shields.io/badge/Playwright-E2E_Audit-2EAD33?style=for-the-badge&logo=playwright&logoColor=white)
![Security](https://img.shields.io/badge/AppSec-RLS_%7C_RBAC_%7C_CSP-b026ff?style=for-the-badge)

Plataforma de comercio electrónico *Single Page Application* (SPA) especializada en indumentaria *techwear*, construida con arquitectura desacoplada (*Jamstack*), renderizado 3D interactivo en WebGL y controles de ciberseguridad aplicados desde el diseño (*Security by Design*).

* **Tienda en producción:** [https://yoru-district-store.netlify.app](https://yoru-district-store.netlify.app)
* **Repositorio:** [https://github.com/FranMN14/yoru-district](https://github.com/FranMN14/yoru-district)

---

## Vista Previa & Demo Interactiva

<!-- ARRASTRA AQUÍ TU VIDEO (.mp4) O CAPTURAS DIRECTAMENTE EN EL EDITOR DE GITHUB -->

| Vista Principal (WebGL 3D & Hero) | Catálogo Dinámico & Filtros | Panel Admin (RBAC) |
| :---: | :---: | :---: |
| ![Hero](images/hero.png) | ![Catálogo](images/catalogo.png) | ![Admin](images/admin.png) |

---

## Arquitectura y Stack Tecnológico

* **Frontend:** HTML5 Semántico, Tailwind CSS, JavaScript Modular (ES6+) y **Three.js** (fondo de partículas WebGL reactivo al cursor).
* **Build Tool & Despliegue:** Vite 5 con integración continua (CI/CD) en **Netlify**.
* **Backend as a Service (BaaS):** **Supabase** (Base de datos PostgreSQL, Authentication, Storage Bucket `yoru-media`).
* **QA & Auditoría Automatizada:** **Playwright** (pruebas E2E y validación de renderizado WebGL en Desktop Chrome y Mobile Chrome).

---

## Controles de Ciberseguridad Implementados (AppSec & DB)

Este proyecto integra medidas defensivas alineadas con **OWASP Top 10** para aplicaciones web modernas:

1. **Control de Acceso Basado en Roles (RBAC) y Row-Level Security (RLS):**
   * Políticas RLS activas en PostgreSQL (`products`, `lookbook_assets`, `profiles`) que permiten lectura pública del catálogo pero restringen operaciones de escritura (`INSERT`, `UPDATE`, `DELETE`) exclusivamente a usuarios autenticados con rol `admin` verificado en base de datos mediante *triggers*.
   * Eliminación de correos privilegiados quemados en el código fuente del cliente para evitar exposición OSINT.
2. **Mitigación de Cross-Site Scripting (XSS) e Inyección de URIs:**
   * Sanitización explícita de cadenas dinámicas (`sanitizeText`) antes de inyectar contenido en el DOM.
   * Validación estricta de recursos multimedia (`sanitizeUrl`) bloqueando esquemas peligrosos (`javascript:`, `data:`, `vbscript:`) y exigiendo protocolo `https://` o rutas locales controladas (`/assets/`).
3. **Cabeceras de Seguridad HTTP (`netlify.toml`):**
   * `Content-Security-Policy` (CSP) controlando orígenes permitidos de scripts, estilos, fuentes y conexiones API/WebSocket.
   * `X-Frame-Options: DENY` y `frame-ancestors 'none'` para prevenir ataques de *Clickjacking*.
   * `Strict-Transport-Security` (HSTS), `X-Content-Type-Options: nosniff`, `Referrer-Policy` y `Permissions-Policy`.
4. **Integridad del Carrito (Anti-Tampering):**
   * Persistencia local (`localStorage`) limitada únicamente a los identificadores (`UUID`) de los productos; los precios y totales se calculan siempre contra los registros reales obtenidos desde Supabase.
5. **Gestión de Secretos y Autenticación:**
   * Credenciales gestionadas mediante variables de entorno (`VITE_*`) aisladas en `.env` (excluido del control de versiones vía `.gitignore`) e inyectadas de forma cifrada en Netlify.
   * Validación de complejidad de contraseñas en el registro y ocultamiento de códigos internos de error de PostgreSQL en producción.

---

## Estructura del Proyecto

```text
yoru-district/
├── public/
│   └── assets/                # Recursos estáticos locales (Hero y categorías)
├── src/
│   ├── css/
│   │   └── style.css          # Estilos glassmorphism, HUD y animaciones
│   └── js/
│       ├── main.js            # Router SPA, sanitización AppSec, carrito e IAM
│       ├── supabase-config.js # Cliente Supabase con variables de entorno
│       └── three-bg.js        # Escena de partículas 3D WebGL con Three.js
├── tests/
│   └── yoru-audit.spec.js     # Suite de auditoría E2E con Playwright
├── index.html                 # Estructura SPA multi-vista
├── netlify.toml               # Reglas de build, redirección SPA y cabeceras HTTP
├── package.json               # Dependencias y scripts de Vite
├── playwright.config.js       # Configuración de pruebas multi-dispositivo
└── vite.config.js             # Configuración del empaquetador Vite
