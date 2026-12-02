const activeOtps = new Map();

export default {
  async fetch(request, env, ctx) {
    const corsHeaders = {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
      "Access-Control-Allow-Headers": "*",
    };

    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: corsHeaders });
    }

    const url = new URL(request.url);
    const action = url.searchParams.get("action");
    const tiket = url.searchParams.get("tiket");

    async function kirimEmailOtomatis(toEmail, subjectEmail, htmlContent) {
      await env.DB.prepare(`CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT)`).run();
      const gasSetting = await env.DB.prepare(`SELECT value FROM settings WHERE key = 'gas_webapp_url'`).first();
      const gasUrl = (gasSetting && gasSetting.value) ? gasSetting.value.trim() : (env.GAS_WEBAPP_URL ? env.GAS_WEBAPP_URL.trim() : "");

      if (gasUrl && gasUrl.startsWith("https://script.google.com/")) {
        try {
          const resGas = await fetch(gasUrl, {
            method: "POST",
            headers: { "Content-Type": "text/plain;charset=utf-8" },
            body: JSON.stringify({ to: toEmail, subject: subjectEmail, html: htmlContent })
          });
          if (resGas.ok) return { sukses: true, via: "Gmail Admin" };
        } catch (e) {}
      }

      const resendApiKey = env.RESEND_API_KEY ? env.RESEND_API_KEY.trim() : null;
      if (resendApiKey) {
        const resResend = await fetch("https://api.resend.com/emails", {
          method: "POST",
          headers: { "Content-Type": "application/json", "Authorization": `Bearer ${resendApiKey}` },
          body: JSON.stringify({
            from: "Portal HTA <onboarding@resend.dev>",
            to: [toEmail],
            subject: subjectEmail,
            html: htmlContent
          })
        });
        if (resResend.ok) return { sukses: true, via: "Resend" };
      }
      return { sukses: false, via: "None" };
    }

    try {
      if (!env.DB) throw new Error("Database belum terhubung.");

      let bodyData = null;
      const contentType = request.headers.get("content-type") || "";
      
      if (request.method === "POST" && contentType.includes("application/json")) {
        try {
          bodyData = await request.clone().json();
        } catch (e) {}
      }

      // Inisialisasi Tabel Users, Settings, dan Admins (Multi-Admin)
      await env.DB.prepare(`CREATE TABLE IF NOT EXISTS users (id INTEGER PRIMARY KEY AUTOINCREMENT, nama TEXT, telepon TEXT, email TEXT UNIQUE, password TEXT, avatar TEXT, bypass_otp TEXT DEFAULT 'false', created_at TEXT)`).run();
      try {
        await env.DB.prepare(`ALTER TABLE users ADD COLUMN bypass_otp TEXT DEFAULT 'false'`).run();
      } catch (e) {}
      await env.DB.prepare(`CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT)`).run();
      await env.DB.prepare(`CREATE TABLE IF NOT EXISTS admins (id INTEGER PRIMARY KEY AUTOINCREMENT, nama TEXT, email TEXT UNIQUE, password TEXT, role TEXT DEFAULT 'Co-Admin', created_at TEXT)`).run();

      // Pastikan Super Admin Utama (dwiadewi45@gmail.com) selalu terdaftar di tabel admins
      const cekSuperAdmin = await env.DB.prepare(`SELECT * FROM admins WHERE email = 'dwiadewi45@gmail.com'`).first();
      if (!cekSuperAdmin) {
        let passDefault = "adminhta2026";
        const legacyPass = await env.DB.prepare(`SELECT value FROM settings WHERE key = 'admin_password'`).first();
        if (legacyPass && legacyPass.value) passDefault = legacyPass.value;
        const waktuInit = new Date().toLocaleString("sv-SE", { timeZone: "Asia/Jakarta" }).replace("T", " ");
        await env.DB.prepare(`INSERT OR IGNORE INTO admins (nama, email, password, role, created_at) VALUES ('Super Admin HTA', 'dwiadewi45@gmail.com', ?, 'Super Admin', ?)`).bind(passDefault, waktuInit).run();
      }

      // Cek Status Pemeliharaan (Maintenance Mode)
      const mStatus = await env.DB.prepare(`SELECT value FROM settings WHERE key = 'maintenance_mode'`).first();
      const isMaintenanceActive = mStatus && mStatus.value === "true";

      if (isMaintenanceActive && action !== "ambil_semua" && action !== "get_kategori" && action !== "get_cabang" && action !== "get_theme" && action !== "get_users" && action !== "get_admins" && action !== "get_custom_html" && request.method !== "PUT") {
        let isLoginOrAdminAction = false;
        if (bodyData) {
          const allowedActions = [
            "kirim_otp", "verifikasi_otp", "set_maintenance", "minta_otp_sandi",
            "konfirmasi_ubah_sandi", "save_kategori", "save_cabang", "save_theme",
            "hapus_data_arsip", "hapus_tiket_satuan", "save_gas_url", "hapus_user", "admin_update_user",
            "tambah_admin", "hapus_admin", "ubah_sandi_admin_lain", "save_custom_html",
            "user_request_signup_otp", "user_verify_signup_otp", "user_request_login_otp", "user_verify_login_otp", "update_profile"
          ];
          if (allowedActions.includes(bodyData.action)) {
            isLoginOrAdminAction = true;
          }
        }

        if (!isLoginOrAdminAction) {
          return new Response(JSON.stringify({
            status: "Maintenance",
            pesan: "Portal pelaporan sedang dalam pemeliharaan berkala. Silakan coba beberapa saat lagi."
          }), { status: 503, headers: { "Content-Type": "application/json", ...corsHeaders } });
        }
      }

      // METHOD GET
      if (request.method === "GET") {
        if (action === "get_theme") {
          let themeData = await env.DB.prepare(`SELECT value FROM settings WHERE key = 'app_theme_config'`).first();
          let defaultTheme = {
            bgColor: "#f4f7f6", cardColor: "#ffffff", textColor: "#333333", headingColor: "#1b2a4a",
            navbarColor: "#ffffff", sidebarColor: "#1b2a4a", primaryColor: "#1b2a4a",
            logoBase64: "", logoWidth: "220px", logoAlign: "center", logoShape: "normal", logoLocations: ["header"]
          };
          let finalTheme = themeData ? { ...defaultTheme, ...JSON.parse(themeData.value) } : defaultTheme;
          return new Response(JSON.stringify({ status: "Sukses", data: finalTheme }), { status: 200, headers: { "Content-Type": "application/json", ...corsHeaders } });
        }

        if (action === "get_custom_html") {
          let htmlData = await env.DB.prepare(`SELECT value FROM settings WHERE key = 'custom_user_html'`).first();
          return new Response(JSON.stringify({ status: "Sukses", html: htmlData ? htmlData.value : "" }), { status: 200, headers: { "Content-Type": "application/json", ...corsHeaders } });
        }

        if (action === "get_admins") {
          const resAdmins = await env.DB.prepare(`SELECT id, nama, email, role, created_at FROM admins ORDER BY id ASC`).all();
          return new Response(JSON.stringify({
            status: "Sukses",
            data: resAdmins.results || []
          }), { status: 200, headers: { "Content-Type": "application/json", ...corsHeaders } });
        }

        if (action === "get_users") {
          const resUsers = await env.DB.prepare(`SELECT id, nama, telepon, email, bypass_otp, created_at FROM users ORDER BY id DESC`).all();
          const gasSetting = await env.DB.prepare(`SELECT value FROM settings WHERE key = 'gas_webapp_url'`).first();
          return new Response(JSON.stringify({
            status: "Sukses",
            gas_url: gasSetting ? gasSetting.value : "",
            data: resUsers.results || []
          }), { status: 200, headers: { "Content-Type": "application/json", ...corsHeaders } });
        }

        // --- TAMBAHAN ENDPOINT CEK KEBERADAAN AKUN USER ---
        if (action === "check_user_active") {
          const emailCheck = (url.searchParams.get("email") || "").trim().toLowerCase();
          if (!emailCheck) {
            return new Response(JSON.stringify({ status: "Invalid", active: false }), { status: 200, headers: { "Content-Type": "application/json", ...corsHeaders } });
          }
          const userRow = await env.DB.prepare(`SELECT id FROM users WHERE email = ?`).bind(emailCheck).first();
          return new Response(JSON.stringify({ status: "Sukses", active: !!userRow }), { status: 200, headers: { "Content-Type": "application/json", ...corsHeaders } });
        }

        if (action === "get_kategori") {
          let kategoriData = await env.DB.prepare(`SELECT value FROM settings WHERE key = 'app_kategori'`).first();
          let defaultKategori = {
            keluhan: ["Pelayanan Cabang / Staff", "Kualitas Produk", "Transaksi / Pembayaran", "Lainnya"],
            pelanggaran: ["Fraud / Pelanggaran Etika", "Kecurangan Keuangan", "Penyalahgunaan Wewenang", "Lainnya"],
            status_pelapor: ["Karyawan", "Bukan Karyawan / Umum", "Lainnya"],
            pihak_terlibat: ["Kepala Cabang / Store Manager", "Staff / Kasir", "Sales / Marketing", "Security / Keamanan", "Lainnya"]
          };
          let parsedKat = kategoriData ? JSON.parse(kategoriData.value) : {};
          let finalKat = {
            keluhan: Array.isArray(parsedKat.keluhan) ? parsedKat.keluhan : defaultKategori.keluhan,
            pelanggaran: Array.isArray(parsedKat.pelanggaran) ? parsedKat.pelanggaran : defaultKategori.pelanggaran,
            status_pelapor: Array.isArray(parsedKat.status_pelapor) ? parsedKat.status_pelapor : defaultKategori.status_pelapor,
            pihak_terlibat: Array.isArray(parsedKat.pihak_terlibat) ? parsedKat.pihak_terlibat : defaultKategori.pihak_terlibat
          };
          return new Response(JSON.stringify({ status: "Sukses", data: finalKat }), { status: 200, headers: { "Content-Type": "application/json", ...corsHeaders } });
        }

        if (action === "get_cabang") {
          let cabangData = await env.DB.prepare(`SELECT value FROM settings WHERE key = 'app_cabang'`).first();
          let defaultCabang = [
            { nama: "Head Office - Jl. Kopo Sayati Bandung", wilayah: "Jawa Barat", alamat: "Jl. Kopo Sayati No.165, Sayati, Margahayu, Bandung" },
            { nama: "Cibaduyut - Bojongloa Kidul", wilayah: "Jawa Barat", alamat: "2HWV+98R, Cibaduyut, Bojongloa Kidul, Bandung City" },
            { nama: "Pasir Kaliki - Paskal Hypersquare", wilayah: "Jawa Barat", alamat: "Ruko Paskal Hypersquare Blok F 30, Bandung" },
            { nama: "Jakarta Pusat - Cikini", wilayah: "DKI Jakarta & Banten", alamat: "Jl. Cikini Raya, Jakarta Pusat" }
          ];
          let finalCabang = cabangData ? JSON.parse(cabangData.value) : defaultCabang;
          return new Response(JSON.stringify({ status: "Sukses", data: finalCabang }), { status: 200, headers: { "Content-Type": "application/json", ...corsHeaders } });
        }

        if (action === "ambil_semua") {
          const resKeluhan = await env.DB.prepare(`SELECT *, 'Keluhan' AS jenis, kategori_keluhan AS kategori FROM keluhan ORDER BY id DESC`).all();
          const resPelanggaran = await env.DB.prepare(`SELECT *, 'Pelanggaran' AS jenis, jenis_pelanggaran AS kategori FROM pelanggaran ORDER BY id DESC`).all();
          let currentMaintenance = isMaintenanceActive ? "true" : "false";

          return new Response(JSON.stringify({
            status: "Sukses",
            maintenance_mode: currentMaintenance,
            data: [...(resKeluhan.results || []), ...(resPelanggaran.results || [])]
          }), { status: 200, headers: { "Content-Type": "application/json", ...corsHeaders } });
        }

        if (tiket) {
          const kodeBersih = tiket.trim().toUpperCase();
          let dataLaporan = null;
          let tipeLaporan = "";
          let jenisSingkat = "";

          if (kodeBersih.startsWith("PLG-")) {
            tipeLaporan = "Laporan Pelanggaran (Whistleblowing)";
            jenisSingkat = "Pelanggaran";
            dataLaporan = await env.DB.prepare(`SELECT id, kode_tiket, status_pelapor, nama_pelapor, nomor_telepon, email_pelapor, wilayah, cabang, jenis_pelanggaran AS kategori, tanggal_mulai, tanggal_sampai, dugaan, yang_terlibat, upload_bukti, status_laporan, catatan_admin, created_at FROM pelanggaran WHERE kode_tiket = ?`).bind(kodeBersih).first();
          } else if (kodeBersih.startsWith("KLH-")) {
            tipeLaporan = "Layanan Keluhan Pelanggan";
            jenisSingkat = "Keluhan";
            dataLaporan = await env.DB.prepare(`SELECT id, kode_tiket, nama_pelapor, nomor_telepon, email_pelapor, wilayah, cabang, kategori_keluhan AS kategori, tanggal_kejadian, isi_keluhan, upload_bukti, status_laporan, catatan_admin, created_at FROM keluhan WHERE kode_tiket = ?`).bind(kodeBersih).first();
          } else {
            return new Response(JSON.stringify({ status: "Gagal", pesan: "Format nomor tiket tidak valid." }), { status: 400, headers: { "Content-Type": "application/json", ...corsHeaders } });
          }

          if (!dataLaporan) {
            return new Response(JSON.stringify({ status: "Gagal", pesan: "Nomor tiket tidak ditemukan." }), { status: 404, headers: { "Content-Type": "application/json", ...corsHeaders } });
          }

          return new Response(JSON.stringify({
            status: "Sukses",
            tipe: tipeLaporan,
            jenis: jenisSingkat,
            data: {
              id: dataLaporan.id, kode_tiket: dataLaporan.kode_tiket, status_pelapor: dataLaporan.status_pelapor || "-",
              nama_pelapor: dataLaporan.nama_pelapor || "Anonim", nomor_telepon: dataLaporan.nomor_telepon || "-",
              email_pelapor: dataLaporan.email_pelapor || "Anonim", cabang: dataLaporan.cabang || "-",
              wilayah: dataLaporan.wilayah || "-", kategori: dataLaporan.kategori || "-",
              tanggal_kejadian: dataLaporan.tanggal_kejadian || "-", tanggal_mulai: dataLaporan.tanggal_mulai || "-",
              tanggal_sampai: dataLaporan.tanggal_sampai || "-", isi_keluhan: dataLaporan.isi_keluhan || "-",
              dugaan: dataLaporan.dugaan || "-", yang_terlibat: dataLaporan.yang_terlibat || "-",
              upload_bukti: dataLaporan.upload_bukti || null, status_laporan: dataLaporan.status_laporan || "Menunggu Verifikasi",
              catatan_admin: dataLaporan.catatan_admin || "Laporan sedang dalam peninjauan.", tanggal_lapor: dataLaporan.created_at
            }
          }), { status: 200, headers: { "Content-Type": "application/json", ...corsHeaders } });
        }

        return new Response(JSON.stringify({ status: "Worker Aktif" }), { status: 200, headers: { "Content-Type": "application/json", ...corsHeaders } });
      }

      // METHOD POST
      if (request.method === "POST") {
        if (contentType.includes("application/json") && bodyData) {

          if (bodyData.action === "save_custom_html") {
            const { html_content } = bodyData;
            await env.DB.prepare(`INSERT INTO settings (key, value) VALUES ('custom_user_html', ?) ON CONFLICT(key) DO UPDATE SET value = ?`).bind(html_content, html_content).run();
            return new Response(JSON.stringify({ status: "Sukses", pesan: "Struktur & Tampilan HTML halaman user berhasil diperbarui!" }), { status: 200, headers: { "Content-Type": "application/json", ...corsHeaders } });
          }

          // --- FITUR MULTI-ADMIN: TAMBAH, UBAH SANDI, DAN HAPUS ADMIN ---
          if (bodyData.action === "tambah_admin") {
            const nama = (bodyData.nama || "").trim();
            const email = (bodyData.email || "").trim().toLowerCase();
            const password = (bodyData.password || "").trim();
            const role = bodyData.role || "Co-Admin";

            if (!nama || !email || !password) {
              return new Response(JSON.stringify({ status: "Gagal", pesan: "Nama, Email, dan Password admin baru wajib diisi!" }), { status: 400, headers: { "Content-Type": "application/json", ...corsHeaders } });
            }
            if (!email.endsWith("@gmail.com")) {
              return new Response(JSON.stringify({ status: "Gagal", pesan: "Wajib menggunakan alamat email @gmail.com!" }), { status: 400, headers: { "Content-Type": "application/json", ...corsHeaders } });
            }

            const cekAda = await env.DB.prepare(`SELECT id FROM admins WHERE email = ?`).bind(email).first();
            if (cekAda) {
              return new Response(JSON.stringify({ status: "Gagal", pesan: "Email admin tersebut sudah terdaftar!" }), { status: 400, headers: { "Content-Type": "application/json", ...corsHeaders } });
            }

            const waktuWIB = new Date().toLocaleString("sv-SE", { timeZone: "Asia/Jakarta" }).replace("T", " ");
            await env.DB.prepare(`INSERT INTO admins (nama, email, password, role, created_at) VALUES (?, ?, ?, ?, ?)`).bind(nama, email, password, role, waktuWIB).run();

            return new Response(JSON.stringify({ status: "Sukses", pesan: `Admin baru (${email}) berhasil ditambahkan!` }), { status: 200, headers: { "Content-Type": "application/json", ...corsHeaders } });
          }

          if (bodyData.action === "ubah_sandi_admin_lain") {
            const { id, password_baru } = bodyData;
            if (!id || !password_baru || password_baru.trim() === "") {
              return new Response(JSON.stringify({ status: "Gagal", pesan: "Password baru tidak boleh kosong." }), { status: 400, headers: { "Content-Type": "application/json", ...corsHeaders } });
            }
            const targetAdmin = await env.DB.prepare(`SELECT email FROM admins WHERE id = ?`).bind(id).first();
            await env.DB.prepare(`UPDATE admins SET password = ? WHERE id = ?`).bind(password_baru.trim(), id).run();
            if (targetAdmin && targetAdmin.email === "dwiadewi45@gmail.com") {
              await env.DB.prepare(`INSERT INTO settings (key, value) VALUES ('admin_password', ?) ON CONFLICT(key) DO UPDATE SET value = ?`).bind(password_baru.trim(), password_baru.trim()).run();
            }
            return new Response(JSON.stringify({ status: "Sukses", pesan: "Password admin berhasil diperbarui!" }), { status: 200, headers: { "Content-Type": "application/json", ...corsHeaders } });
          }

          if (bodyData.action === "hapus_admin") {
            const { id } = bodyData;
            const targetAdmin = await env.DB.prepare(`SELECT email FROM admins WHERE id = ?`).bind(id).first();
            if (!targetAdmin) {
              return new Response(JSON.stringify({ status: "Gagal", pesan: "Data admin tidak ditemukan." }), { status: 404, headers: { "Content-Type": "application/json", ...corsHeaders } });
            }
            if (targetAdmin.email === "dwiadewi45@gmail.com") {
              return new Response(JSON.stringify({ status: "Gagal", pesan: "Super Admin Utama (dwiadewi45@gmail.com) tidak dapat dihapus!" }), { status: 400, headers: { "Content-Type": "application/json", ...corsHeaders } });
            }
            await env.DB.prepare(`DELETE FROM admins WHERE id = ?`).bind(id).run();
            return new Response(JSON.stringify({ status: "Sukses", pesan: `Akses admin ${targetAdmin.email} berhasil dihapus.` }), { status: 200, headers: { "Content-Type": "application/json", ...corsHeaders } });
          }
          // --------------------------------------------------------------

          // --- ADMIN MENGUBAH SANDI USER & BYPASS VERIFIKASI OTP EMAIL ---
          if (bodyData.action === "admin_update_user") {
            const { id, password_baru, bypass_otp } = bodyData;
            if (!id) {
              return new Response(JSON.stringify({ status: "Gagal", pesan: "ID Pengguna tidak valid." }), { status: 400, headers: { "Content-Type": "application/json", ...corsHeaders } });
            }

            const bypassVal = bypass_otp === "true" || bypass_otp === true ? "true" : "false";

            if (password_baru && password_baru.trim() !== "") {
              await env.DB.prepare(`UPDATE users SET password = ?, bypass_otp = ? WHERE id = ?`).bind(password_baru.trim(), bypassVal, id).run();
            } else {
              await env.DB.prepare(`UPDATE users SET bypass_otp = ? WHERE id = ?`).bind(bypassVal, id).run();
            }

            return new Response(JSON.stringify({
              status: "Sukses",
              pesan: "Pengaturan akun pengguna berhasil diperbarui oleh Admin!"
            }), { status: 200, headers: { "Content-Type": "application/json", ...corsHeaders } });
          }

          if (bodyData.action === "update_profile") {
            const email = (bodyData.email || "").trim().toLowerCase();
            const namaBaru = (bodyData.nama || "").trim();
            const sandiBaru = bodyData.password || "";
            const avatarBaru = bodyData.avatar || "";

            const userCek = await env.DB.prepare(`SELECT * FROM users WHERE email = ?`).bind(email).first();
            if (!userCek) {
              return new Response(JSON.stringify({ status: "Gagal", pesan: "Akun tidak ditemukan." }), { status: 404, headers: { "Content-Type": "application/json", ...corsHeaders } });
            }

            let queryUpdate = `UPDATE users SET nama = ?`;
            let paramsUpdate = [namaBaru || userCek.nama];

            if (sandiBaru) {
              queryUpdate += `, password = ?`;
              paramsUpdate.push(sandiBaru);
            }
            if (avatarBaru !== undefined) {
              queryUpdate += `, avatar = ?`;
              paramsUpdate.push(avatarBaru);
            }

            queryUpdate += ` WHERE email = ?`;
            paramsUpdate.push(email);

            await env.DB.prepare(queryUpdate).bind(...paramsUpdate).run();
            const updatedUser = await env.DB.prepare(`SELECT nama, telepon, email, avatar FROM users WHERE email = ?`).bind(email).first();

            return new Response(JSON.stringify({
              status: "Sukses",
              pesan: "Profil berhasil diperbarui!",
              user: { nama: updatedUser.nama, telepon: updatedUser.telepon, email: updatedUser.email, avatar: updatedUser.avatar || "" }
            }), { status: 200, headers: { "Content-Type": "application/json", ...corsHeaders } });
          }

          if (bodyData.action === "user_request_signup_otp") {
            const nama = (bodyData.nama || "").trim();
            const telepon = (bodyData.telepon || "").trim();
            const email = (bodyData.email || "").trim().toLowerCase();
            const password = bodyData.password || "";

            if (!nama || !telepon || !email || !password) {
              return new Response(JSON.stringify({ status: "Gagal", pesan: "Semua kolom wajib diisi!" }), { status: 400, headers: { "Content-Type": "application/json", ...corsHeaders } });
            }
            if (!email.endsWith("@gmail.com")) {
              return new Response(JSON.stringify({ status: "Gagal", pesan: "Wajib menggunakan email berdomain @gmail.com!" }), { status: 400, headers: { "Content-Type": "application/json", ...corsHeaders } });
            }

            const cekUser = await env.DB.prepare(`SELECT id FROM users WHERE email = ?`).bind(email).first();
            if (cekUser) {
              return new Response(JSON.stringify({ status: "Gagal", pesan: "Email sudah terdaftar. Silakan Login." }), { status: 400, headers: { "Content-Type": "application/json", ...corsHeaders } });
            }

            const kodeOtp = Math.floor(100000 + Math.random() * 900000).toString();
            activeOtps.set("SIGNUP_" + email, { otp: kodeOtp, nama, telepon, email, password, waktu: Date.now() });

            await kirimEmailOtomatis(email, `[Verifikasi Akun HTA] ${kodeOtp}`, `<h2>Kode Verifikasi OTP Anda</h2><h1>${kodeOtp}</h1>`);
            return new Response(JSON.stringify({ status: "Sukses", pesan: `Kode OTP terkirim ke ${email}` }), { status: 200, headers: { "Content-Type": "application/json", ...corsHeaders } });
          }

          if (bodyData.action === "user_verify_signup_otp") {
            const email = (bodyData.email || "").trim().toLowerCase();
            const otpInput = (bodyData.otp || "").trim();
            const dataPending = activeOtps.get("SIGNUP_" + email);

            if (!dataPending || dataPending.otp !== otpInput) {
              return new Response(JSON.stringify({ status: "Gagal", pesan: "Kode OTP salah atau sudah kedaluwarsa!" }), { status: 400, headers: { "Content-Type": "application/json", ...corsHeaders } });
            }

            activeOtps.delete("SIGNUP_" + email);
            const waktuWIB = new Date().toLocaleString("sv-SE", { timeZone: "Asia/Jakarta" }).replace("T", " ");

            await env.DB.prepare(`INSERT INTO users (nama, telepon, email, password, avatar, bypass_otp, created_at) VALUES (?, ?, ?, ?, ?, 'false', ?)`).bind(dataPending.nama, dataPending.telepon, dataPending.email, dataPending.password, "", waktuWIB).run();

            return new Response(JSON.stringify({
              status: "Sukses",
              pesan: "Akun aktif!",
              user: { nama: dataPending.nama, telepon: dataPending.telepon, email: dataPending.email, avatar: "" }
            }), { status: 200, headers: { "Content-Type": "application/json", ...corsHeaders } });
          }

          if (bodyData.action === "user_request_login_otp") {
            const email = (bodyData.email || "").trim().toLowerCase();
            const password = bodyData.password || "";

            const userRow = await env.DB.prepare(`SELECT nama, telepon, email, password, avatar, bypass_otp FROM users WHERE email = ?`).bind(email).first();
            if (!userRow || userRow.password !== password) {
              return new Response(JSON.stringify({ status: "Gagal", pesan: "Email atau Password salah!" }), { status: 401, headers: { "Content-Type": "application/json", ...corsHeaders } });
            }

            if (userRow.bypass_otp === "true") {
              return new Response(JSON.stringify({
                status: "Sukses",
                bypass_otp: true,
                pesan: "Login berhasil (Verifikasi Email dinonaktifkan oleh Admin).",
                user: { nama: userRow.nama, telepon: userRow.telepon, email: userRow.email, avatar: userRow.avatar || "" }
              }), { status: 200, headers: { "Content-Type": "application/json", ...corsHeaders } });
            }

            const kodeOtpLogin = Math.floor(100000 + Math.random() * 900000).toString();
            activeOtps.set("LOGIN_" + email, { otp: kodeOtpLogin, email: userRow.email, nama: userRow.nama, telepon: userRow.telepon, avatar: userRow.avatar || "", waktu: Date.now() });

            await kirimEmailOtomatis(email, `[Verifikasi Login HTA] ${kodeOtpLogin}`, `<h2>Kode OTP Login</h2><h1>${kodeOtpLogin}</h1>`);
            return new Response(JSON.stringify({ status: "Sukses", bypass_otp: false, pesan: `OTP login terkirim ke ${email}` }), { status: 200, headers: { "Content-Type": "application/json", ...corsHeaders } });
          }

          if (bodyData.action === "user_verify_login_otp") {
            const email = (bodyData.email || "").trim().toLowerCase();
            const otpInput = (bodyData.otp || "").trim();
            const dataLogin = activeOtps.get("LOGIN_" + email);

            if (!dataLogin || dataLogin.otp !== otpInput) {
              return new Response(JSON.stringify({ status: "Gagal", pesan: "Kode OTP salah!" }), { status: 400, headers: { "Content-Type": "application/json", ...corsHeaders } });
            }

            activeOtps.delete("LOGIN_" + email);
            return new Response(JSON.stringify({
              status: "Sukses",
              pesan: "Login sukses!",
              user: { nama: dataLogin.nama, telepon: dataLogin.telepon, email: dataLogin.email, avatar: dataLogin.avatar }
            }), { status: 200, headers: { "Content-Type": "application/json", ...corsHeaders } });
          }

          if (bodyData.action === "save_gas_url") {
            const { gas_url } = bodyData;
            await env.DB.prepare(`INSERT INTO settings (key, value) VALUES ('gas_webapp_url', ?) ON CONFLICT(key) DO UPDATE SET value = ?`).bind(gas_url, gas_url).run();
            return new Response(JSON.stringify({ status: "Sukses", pesan: "URL Relay tersimpan!" }), { status: 200, headers: { "Content-Type": "application/json", ...corsHeaders } });
          }

          if (bodyData.action === "hapus_user") {
            const { id } = bodyData;
            await env.DB.prepare(`DELETE FROM users WHERE id = ?`).bind(id).run();
            return new Response(JSON.stringify({ status: "Sukses", pesan: "User dihapus." }), { status: 200, headers: { "Content-Type": "application/json", ...corsHeaders } });
          }

          if (bodyData.action === "save_theme") {
            const { theme_json } = bodyData;
            await env.DB.prepare(`INSERT INTO settings (key, value) VALUES ('app_theme_config', ?) ON CONFLICT(key) DO UPDATE SET value = ?`).bind(theme_json, theme_json).run();
            return new Response(JSON.stringify({ status: "Sukses", pesan: "Tema tersimpan!" }), { status: 200, headers: { "Content-Type": "application/json", ...corsHeaders } });
          }

          if (bodyData.action === "save_kategori") {
            const { kategori_json } = bodyData;
            await env.DB.prepare(`INSERT INTO settings (key, value) VALUES ('app_kategori', ?) ON CONFLICT(key) DO UPDATE SET value = ?`).bind(kategori_json, kategori_json).run();
            return new Response(JSON.stringify({ status: "Sukses", pesan: "Kategori, Status Pelapor & Pihak Terlibat berhasil diperbarui!" }), { status: 200, headers: { "Content-Type": "application/json", ...corsHeaders } });
          }

          if (bodyData.action === "save_cabang") {
            const { cabang_json } = bodyData;
            await env.DB.prepare(`INSERT INTO settings (key, value) VALUES ('app_cabang', ?) ON CONFLICT(key) DO UPDATE SET value = ?`).bind(cabang_json, cabang_json).run();
            return new Response(JSON.stringify({ status: "Sukses", pesan: "Daftar cabang berhasil diperbarui!" }), { status: 200, headers: { "Content-Type": "application/json", ...corsHeaders } });
          }

          // --- RESET SANDI MULTI-ADMIN ---
          if (bodyData.action === "minta_otp_sandi") {
            const email = (bodyData.email || "").trim().toLowerCase();
            const cekAdmin = await env.DB.prepare(`SELECT * FROM admins WHERE email = ?`).bind(email).first();
            if (!cekAdmin) {
              return new Response(JSON.stringify({ status: "Gagal", pesan: "Email tersebut tidak terdaftar sebagai Admin!" }), { status: 404, headers: { "Content-Type": "application/json", ...corsHeaders } });
            }

            const kodeOtp = Math.floor(100000 + Math.random() * 900000).toString();
            activeOtps.set("RESET_" + email, kodeOtp);
            const hasilKirim = await kirimEmailOtomatis(email, `[Reset Sandi Admin] ${kodeOtp}`, `<h2>Permintaan Reset Sandi Admin</h2><p>Halo <b>${cekAdmin.nama}</b>, kode OTP pemulihan Anda adalah:</p><h1 style="color: #d9534f; letter-spacing: 3px;">${kodeOtp}</h1>`);
            if (!hasilKirim.sukses) {
              return new Response(JSON.stringify({ status: "Gagal", pesan: "Gagal mengirim email OTP. Pastikan URL Web App Google Apps Script sudah disimpan." }), { status: 400, headers: { "Content-Type": "application/json", ...corsHeaders } });
            }
            return new Response(JSON.stringify({ status: "Sukses", pesan: `Kode OTP pemulihan telah dikirim ke ${email}.` }), { status: 200, headers: { "Content-Type": "application/json", ...corsHeaders } });
          }

          if (bodyData.action === "konfirmasi_ubah_sandi") {
            const email = (bodyData.email || "").trim().toLowerCase();
            const { otp, sandi_baru } = bodyData;
            const kodeSimpan = activeOtps.get("RESET_" + email);
            if (kodeSimpan && kodeSimpan === otp) {
              activeOtps.delete("RESET_" + email);
              await env.DB.prepare(`UPDATE admins SET password = ? WHERE email = ?`).bind(sandi_baru, email).run();
              if (email === "dwiadewi45@gmail.com") {
                await env.DB.prepare(`INSERT INTO settings (key, value) VALUES ('admin_password', ?) ON CONFLICT(key) DO UPDATE SET value = ?`).bind(sandi_baru, sandi_baru).run();
              }
              return new Response(JSON.stringify({ status: "Sukses", pesan: "Password admin berhasil diubah." }), { status: 200, headers: { "Content-Type": "application/json", ...corsHeaders } });
            } else {
              return new Response(JSON.stringify({ status: "Gagal", pesan: "Kode OTP salah atau kedaluwarsa." }), { status: 400, headers: { "Content-Type": "application/json", ...corsHeaders } });
            }
          }

          // --- LOGIN MULTI-ADMIN ---
          if (bodyData.action === "kirim_otp") {
            const email = (bodyData.email || "").trim().toLowerCase();
            const password = bodyData.password || "";

            const adminRow = await env.DB.prepare(`SELECT * FROM admins WHERE email = ?`).bind(email).first();
            if (!adminRow || adminRow.password !== password) {
              return new Response(JSON.stringify({ status: "Gagal", pesan: "Email atau Password Admin salah, atau belum terdaftar sebagai Admin!" }), { status: 401, headers: { "Content-Type": "application/json", ...corsHeaders } });
            }

            const kodeOtp = Math.floor(100000 + Math.random() * 900000).toString();
            activeOtps.set("ADMIN_LOGIN_" + email, { otp: kodeOtp, email: adminRow.email, nama: adminRow.nama, role: adminRow.role });
            const hasilKirim = await kirimEmailOtomatis(email, `[Kode Verifikasi Admin] ${kodeOtp}`, `<h2>Verifikasi Login Panel Admin</h2><p>Halo <b>${adminRow.nama}</b> (${adminRow.role}), kode verifikasi OTP Anda adalah:</p><h1 style="color: #0275d8; letter-spacing: 3px;">${kodeOtp}</h1>`);
            if (!hasilKirim.sukses) {
              return new Response(JSON.stringify({ status: "Gagal", pesan: "Gagal mengirim email OTP login admin. Periksa kembali URL Google Apps Script." }), { status: 400, headers: { "Content-Type": "application/json", ...corsHeaders } });
            }
            return new Response(JSON.stringify({ status: "Sukses", pesan: `Kode OTP telah dikirim ke email ${email}!` }), { status: 200, headers: { "Content-Type": "application/json", ...corsHeaders } });
          }

          if (bodyData.action === "verifikasi_otp") {
            const email = (bodyData.email || "").trim().toLowerCase();
            const otp = (bodyData.otp || "").trim();
            const dataSimpan = activeOtps.get("ADMIN_LOGIN_" + email);
            if (dataSimpan && dataSimpan.otp === otp) {
              activeOtps.delete("ADMIN_LOGIN_" + email);
              return new Response(JSON.stringify({
                status: "Sukses",
                pesan: "Verifikasi berhasil!",
                admin: { email: dataSimpan.email, nama: dataSimpan.nama, role: dataSimpan.role }
              }), { status: 200, headers: { "Content-Type": "application/json", ...corsHeaders } });
            } else {
              return new Response(JSON.stringify({ status: "Gagal", pesan: "Kode OTP salah atau kedaluwarsa." }), { status: 400, headers: { "Content-Type": "application/json", ...corsHeaders } });
            }
          }

          if (bodyData.action === "set_maintenance") {
            const { value } = bodyData;
            await env.DB.prepare(`INSERT INTO settings (key, value) VALUES ('maintenance_mode', ?) ON CONFLICT(key) DO UPDATE SET value = ?`).bind(value, value).run();
            return new Response(JSON.stringify({ status: "Sukses", pesan: "Status pemeliharaan diperbarui." }), { status: 200, headers: { "Content-Type": "application/json", ...corsHeaders } });
          }

          if (bodyData.action === "hapus_data_arsip") {
            const { kategori_hapus } = bodyData;
            let statusTarget = "";
            if (kategori_hapus === "selesai") statusTarget = "Selesai";
            else if (kategori_hapus === "ditolak") statusTarget = "Ditolak";

            if (statusTarget) {
              await env.DB.prepare(`DELETE FROM keluhan WHERE status_laporan = ?`).bind(statusTarget).run();
              await env.DB.prepare(`DELETE FROM pelanggaran WHERE status_laporan = ?`).bind(statusTarget).run();
              return new Response(JSON.stringify({ status: "Sukses", pesan: `Pembersihan laporan "${statusTarget}" berhasil.` }), { status: 200, headers: { "Content-Type": "application/json", ...corsHeaders } });
            } else if (kategori_hapus === "semua") {
              await env.DB.prepare(`DELETE FROM keluhan`).run();
              await env.DB.prepare(`DELETE FROM pelanggaran`).run();
              return new Response(JSON.stringify({ status: "Sukses", pesan: "Pembersihan total seluruh laporan berhasil." }), { status: 200, headers: { "Content-Type": "application/json", ...corsHeaders } });
            }
          }

          if (bodyData.action === "hapus_tiket_satuan") {
            const { kode_tiket } = bodyData;
            const kodeBersih = (kode_tiket || "").trim().toUpperCase();
            if (kodeBersih.startsWith("KLH-")) {
              await env.DB.prepare(`DELETE FROM keluhan WHERE kode_tiket = ?`).bind(kodeBersih).run();
            } else if (kodeBersih.startsWith("PLG-")) {
              await env.DB.prepare(`DELETE FROM pelanggaran WHERE kode_tiket = ?`).bind(kodeBersih).run();
            }
            return new Response(JSON.stringify({ status: "Sukses", pesan: `Tiket ${kodeBersih} berhasil dihapus!` }), { status: 200, headers: { "Content-Type": "application/json", ...corsHeaders } });
          }
        }

        // Penanganan Pengiriman Laporan
        let payloadLaporan = bodyData;
        if (!payloadLaporan) {
          try {
            const formData = await request.formData();
            payloadLaporan = {};
            for (let pair of formData.entries()) {
              if (pair[0] === "upload_bukti" && pair[1] && typeof pair[1] === "object" && pair[1].size > 0) {
                const fileObj = pair[1];
                const arrayBuffer = await fileObj.arrayBuffer();
                let binary = "";
                const bytes = new Uint8Array(arrayBuffer);
                for (let i = 0; i < bytes.byteLength; i++) {
                  binary += String.fromCharCode(bytes[i]);
                }
                payloadLaporan.fileBase64 = btoa(binary);
                payloadLaporan.fileName = fileObj.name;
                payloadLaporan.fileMime = fileObj.type || "application/octet-stream";
              } else {
                payloadLaporan[pair[0]] = pair[1];
              }
            }
          } catch(e) {}
        }

        if (!payloadLaporan || !payloadLaporan.jenis_layanan) {
          return new Response(JSON.stringify({ status: "Gagal", pesan: "Data pengiriman tidak valid." }), { status: 400, headers: { "Content-Type": "application/json", ...corsHeaders } });
        }

        // --- VALIDASI KEBERADAAN AKUN USER DI DATABASE (TIDAK BOLEH KIRIM LAPORAN JIKA AKUN SUDAH DIHAPUS ADMIN) ---
        const emailPelaporSubmit = (payloadLaporan.email_pelapor || "").trim().toLowerCase();
        if (emailPelaporSubmit && emailPelaporSubmit !== "-") {
          const cekUserAktif = await env.DB.prepare(`SELECT id FROM users WHERE email = ?`).bind(emailPelaporSubmit).first();
          if (!cekUserAktif) {
            return new Response(JSON.stringify({ 
              status: "Gagal", 
              pesan: "Akun Anda telah dihapus atau dicabut aksesnya oleh Administrator. Sesi anda diakhiri." 
            }), { status: 401, headers: { "Content-Type": "application/json", ...corsHeaders } });
          }
        }
        // --------------------------------------------------------------------------------------------------------

        const jenisLayanan = payloadLaporan.jenis_layanan;
        const email_pelapor = (payloadLaporan.email_pelapor || "").trim();
        const nomor_telepon = (payloadLaporan.nomor_telepon || "").trim();

        if (email_pelapor && email_pelapor !== "-" && !email_pelapor.toLowerCase().endsWith("@gmail.com")) {
          throw new Error("Mohon gunakan alamat email berdomain @gmail.com yang valid.");
        }

        // Validasi Tanggal Tidak Boleh Melebihi Hari Ini (WIB)
        const waktuRealtimeWIB = new Date().toLocaleString("sv-SE", { timeZone: "Asia/Jakarta" }).replace("T", " ");
        const hariIniWIB = waktuRealtimeWIB.split(" ")[0];

        const tglInputUtama = payloadLaporan.tanggal_kejadian || payloadLaporan.tanggal_mulai || "-";
        const tglInputSampai = payloadLaporan.tanggal_sampai || "-";

        if (tglInputUtama !== "-" && tglInputUtama > hariIniWIB) {
          return new Response(JSON.stringify({ status: "Gagal", pesan: "Tanggal kejadian tidak boleh melebihi tanggal hari ini!" }), { status: 400, headers: { "Content-Type": "application/json", ...corsHeaders } });
        }
        if (tglInputSampai !== "-" && tglInputSampai > hariIniWIB) {
          return new Response(JSON.stringify({ status: "Gagal", pesan: "Tanggal selesai kejadian tidak boleh melebihi tanggal hari ini!" }), { status: 400, headers: { "Content-Type": "application/json", ...corsHeaders } });
        }
        if (tglInputUtama !== "-" && tglInputSampai !== "-" && tglInputSampai < tglInputUtama) {
          return new Response(JSON.stringify({ status: "Gagal", pesan: "Tanggal selesai kejadian tidak boleh mendahului tanggal mulai!" }), { status: 400, headers: { "Content-Type": "application/json", ...corsHeaders } });
        }

        // Proses Upload ke Google Drive Admin
        let fileUrlFinal = null;
        if (payloadLaporan.fileBase64 && payloadLaporan.fileName) {
          const gasSetting = await env.DB.prepare(`SELECT value FROM settings WHERE key = 'gas_webapp_url'`).first();
          const gasUrl = (gasSetting && gasSetting.value) ? gasSetting.value.trim() : (env.GAS_WEBAPP_URL ? env.GAS_WEBAPP_URL.trim() : "");

          if (!gasUrl || !gasUrl.startsWith("https://script.google.com/")) {
            return new Response(JSON.stringify({ 
              status: "Gagal", 
              pesan: "URL Google Apps Script belum disimpan di menu Pengaturan Relay OTP Panel Admin!" 
            }), { status: 400, headers: { "Content-Type": "application/json", ...corsHeaders } });
          }

          try {
            const resGas = await fetch(gasUrl, {
              method: "POST",
              headers: { "Content-Type": "text/plain;charset=utf-8" },
              body: JSON.stringify({ 
                fileBase64: payloadLaporan.fileBase64, 
                fileName: payloadLaporan.fileName, 
                fileMime: payloadLaporan.fileMime 
              })
            });
            const rawText = await resGas.text();
            let jsonGas = null;
            try { 
              jsonGas = JSON.parse(rawText); 
            } catch (errJson) {
              return new Response(JSON.stringify({ 
                status: "Gagal", 
                pesan: "Google Apps Script menolak akses Drive. Pastikan Anda sudah memberikan izin dan melakukan New Deployment!" 
              }), { status: 400, headers: { "Content-Type": "application/json", ...corsHeaders } });
            }

            if (jsonGas && jsonGas.status === "Sukses" && jsonGas.fileUrl) {
              fileUrlFinal = jsonGas.fileUrl;
            } else {
              return new Response(JSON.stringify({ 
                status: "Gagal", 
                pesan: "Gagal menyimpan ke Google Drive: " + (jsonGas ? jsonGas.pesan : "Respons tidak valid") 
              }), { status: 400, headers: { "Content-Type": "application/json", ...corsHeaders } });
            }
          } catch (e) {
            return new Response(JSON.stringify({ 
              status: "Gagal", 
              pesan: "Gagal menghubungi Google Apps Script: " + e.message 
            }), { status: 500, headers: { "Content-Type": "application/json", ...corsHeaders } });
          }
        }

        let kodeTiket = "";
        let subjectAdmin = "";
        let htmlAdmin = "";

        if (jenisLayanan === "pelanggaran") {
          kodeTiket = "PLG-" + Date.now();
          await env.DB.prepare(`CREATE TABLE IF NOT EXISTS pelanggaran (id INTEGER PRIMARY KEY AUTOINCREMENT, kode_tiket TEXT, status_pelapor TEXT, nama_pelapor TEXT, nomor_telepon TEXT, email_pelapor TEXT, wilayah TEXT, cabang TEXT, jenis_pelanggaran TEXT, tanggal_mulai TEXT, tanggal_sampai TEXT, dugaan TEXT, yang_terlibat TEXT, upload_bukti TEXT, persetujuan_syarat TEXT, izin_promosi TEXT, izin_pertukaran TEXT, created_at TEXT, status_laporan TEXT, catatan_admin TEXT)`).run();
          await env.DB.prepare(
            `INSERT INTO pelanggaran (kode_tiket, status_pelapor, nama_pelapor, nomor_telepon, email_pelapor, wilayah, cabang, jenis_pelanggaran, tanggal_mulai, tanggal_sampai, dugaan, yang_terlibat, upload_bukti, persetujuan_syarat, izin_promosi, izin_pertukaran, created_at, status_laporan, catatan_admin) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Menunggu Verifikasi', 'Laporan telah diterima sistem dan sedang menunggu peninjauan tim terkait.')`
          ).bind(
            kodeTiket, payloadLaporan.status_pelapor || "-", payloadLaporan.nama_pelapor || "Anonim",
            nomor_telepon, email_pelapor || "Anonim", payloadLaporan.wilayah || "-", payloadLaporan.cabang || "-",
            payloadLaporan.kategori || payloadLaporan.jenis_pelanggaran || "-", tglInputUtama, tglInputSampai,
            payloadLaporan.isi_laporan || payloadLaporan.dugaan || "-", payloadLaporan.yang_terlibat || "-", fileUrlFinal || null,
            payloadLaporan.persetujuan_syarat || "Tidak", payloadLaporan.izin_promosi || "Tidak", payloadLaporan.izin_pertukaran || "Tidak", waktuRealtimeWIB
          ).run();

          subjectAdmin = `[Laporan Pelanggaran - ${kodeTiket}]`;
          htmlAdmin = `<h2>Laporan Pelanggaran Baru (Whistleblowing)</h2><p><b>No Tiket:</b> ${kodeTiket}</p><p><b>Waktu:</b> ${waktuRealtimeWIB} WIB</p><p><b>Status Pelapor:</b> ${payloadLaporan.status_pelapor || '-'}</p><p><b>Pihak Terlibat:</b> ${payloadLaporan.yang_terlibat || '-'}</p><p><b>Cabang:</b> ${payloadLaporan.cabang}</p><p><b>Bukti Berkas:</b> ${fileUrlFinal ? '<a href="'+fileUrlFinal+'" target="_blank">Buka File di Google Drive</a>' : 'Tidak ada lampiran'}</p>`;

        } else if (jenisLayanan === "keluhan") {
          kodeTiket = "KLH-" + Date.now();
          await env.DB.prepare(`CREATE TABLE IF NOT EXISTS keluhan (id INTEGER PRIMARY KEY AUTOINCREMENT, kode_tiket TEXT, nama_pelapor TEXT, nomor_telepon TEXT, email_pelapor TEXT, wilayah TEXT, cabang TEXT, kategori_keluhan TEXT, tanggal_kejadian TEXT, isi_keluhan TEXT, upload_bukti TEXT, persetujuan_syarat TEXT, izin_promosi TEXT, izin_pertukaran TEXT, created_at TEXT, status_laporan TEXT, catatan_admin TEXT)`).run();
          await env.DB.prepare(
            `INSERT INTO keluhan (kode_tiket, nama_pelapor, nomor_telepon, email_pelapor, wilayah, cabang, kategori_keluhan, tanggal_kejadian, isi_keluhan, upload_bukti, persetujuan_syarat, izin_promosi, izin_pertukaran, created_at, status_laporan, catatan_admin) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Menunggu Verifikasi', 'Keluhan telah diterima dan sedang dalam antrean tindak lanjut Customer Care.')`
          ).bind(
            kodeTiket, payloadLaporan.nama_pelapor || "-", nomor_telepon, email_pelapor,
            payloadLaporan.wilayah || "-", payloadLaporan.cabang || "-", payloadLaporan.kategori || payloadLaporan.kategori_keluhan || "-",
            tglInputUtama, payloadLaporan.isi_laporan || payloadLaporan.isi_keluhan || "-", fileUrlFinal || null,
            payloadLaporan.persetujuan_syarat || "Tidak", payloadLaporan.izin_promosi || "Tidak", payloadLaporan.izin_pertukaran || "Tidak", waktuRealtimeWIB
          ).run();

          subjectAdmin = `[Laporan Keluhan - ${kodeTiket}]`;
          htmlAdmin = `<h2>Laporan Keluhan Pelanggan Baru</h2><p><b>No Tiket:</b> ${kodeTiket}</p><p><b>Waktu:</b> ${waktuRealtimeWIB} WIB</p><p><b>Cabang:</b> ${payloadLaporan.cabang}</p><p><b>Bukti Berkas:</b> ${fileUrlFinal ? '<a href="'+fileUrlFinal+'" target="_blank">Buka File di Google Drive</a>' : 'Tidak ada lampiran'}</p>`;
        }

        // OPSI A: BROADCAST NOTIFIKASI LAPORAN BARU KE SEMUA ADMIN TERDAFTAR
        const semuaAdminRes = await env.DB.prepare(`SELECT email FROM admins`).all();
        const daftarEmailAdmin = (semuaAdminRes.results || []).map(a => a.email).filter(Boolean);
        if (daftarEmailAdmin.length === 0) daftarEmailAdmin.push("dwiadewi45@gmail.com");

        await Promise.all(daftarEmailAdmin.map(emailTujuan => kirimEmailOtomatis(emailTujuan, subjectAdmin, htmlAdmin)));

        return new Response(JSON.stringify({ 
          status: "Sukses", 
          pesan: "Laporan berhasil disimpan!", 
          tiket: kodeTiket,
          fileUrl: fileUrlFinal 
        }), {
          status: 200, headers: { "Content-Type": "application/json", ...corsHeaders }
        });
      }

      // METHOD PUT (UPDATE STATUS & KIRIM OTOMATIS EMAIL NOTIFIKASI KE PELAPOR)
      if (request.method === "PUT") {
        const body = await request.json();
        const { kode_tiket, status_laporan, catatan_admin } = body;
        const kodeBersih = kode_tiket.trim().toUpperCase();
        let queryUpdate = "";
        let dataLaporan = null;

        if (kodeBersih.startsWith("PLG-")) {
          queryUpdate = `UPDATE pelanggaran SET status_laporan = ?, catatan_admin = ? WHERE kode_tiket = ?`;
          dataLaporan = await env.DB.prepare(`SELECT * FROM pelanggaran WHERE kode_tiket = ?`).bind(kodeBersih).first();
        } else if (kodeBersih.startsWith("KLH-")) {
          queryUpdate = `UPDATE keluhan SET status_laporan = ?, catatan_admin = ? WHERE kode_tiket = ?`;
          dataLaporan = await env.DB.prepare(`SELECT * FROM keluhan WHERE kode_tiket = ?`).bind(kodeBersih).first();
        }

        await env.DB.prepare(queryUpdate).bind(status_laporan, catatan_admin, kodeBersih).run();

        // Kirim Notifikasi Email Otomatis ke Pelapor Jika Email Valid Berdomain @gmail.com
        if (dataLaporan && dataLaporan.email_pelapor && dataLaporan.email_pelapor.toLowerCase().endsWith("@gmail.com")) {
          const subjekNotif = `[Pembaruan Status Laporan - ${kodeBersih}] Status: ${status_laporan}`;
          const htmlNotif = `
            <div style="font-family: Arial, sans-serif; max-width: 500px; margin: 0 auto; padding: 20px; border: 1px solid #e2e8f0; border-radius: 8px;">
              <h2 style="color: #1b2a4a; margin-top: 0;">Pemberitahuan Status Laporan HTA</h2>
              <p>Halo <b>${dataLaporan.nama_pelapor || 'Pelapor'}</b>,</p>
              <p>Terdapat pembaruan status untuk laporan dengan nomor tiket <b>${kodeBersih}</b>:</p>
              <div style="background: #f8f9fa; padding: 15px; border-radius: 6px; margin: 15px 0;">
                <p style="margin: 5px 0;"><b>Status Terbaru:</b> <span style="color: #0275d8; font-weight: bold;">${status_laporan}</span></p>
                <p style="margin: 5px 0;"><b>Catatan / Tindak Lanjut:</b> ${catatan_admin || '-'}</p>
              </div>
              <p style="font-size: 12px; color: #777;">Terima kasih telah menggunakan portal layanan PT Hartadinata Abadi Tbk.</p>
            </div>
          `;
          await kirimEmailOtomatis(dataLaporan.email_pelapor, subjekNotif, htmlNotif);
        }

        return new Response(JSON.stringify({ status: "Sukses", pesan: "Status berhasil diperbarui dan notifikasi email terkirim ke pelapor!" }), { status: 200, headers: { "Content-Type": "application/json", ...corsHeaders } });
      }

      return new Response(JSON.stringify({ status: "Gagal", pesan: "Method tidak diizinkan" }), { status: 405, headers: { "Content-Type": "application/json", ...corsHeaders } });

    } catch (err) {
      return new Response(JSON.stringify({ status: "Gagal", pesan: err.message }), { status: 500, headers: { "Content-Type": "application/json", ...corsHeaders } });
    }
  }
};