(() => {
  "use strict";

  const STORAGE = {
    bookings: "aloYellowAdminSystem.bookings.v1",
    employees: "aloYellowAdminSystem.employees.v1",
    pricing: "aloYellowAdminSystem.pricing.v1",
    expenses: "aloYellowAdminSystem.expenses.v1"
  };
  const SETTINGS_KEY = "aloYellowAdminSystem.settings.v1";
  const DELETED_BOOKINGS_KEY = "aloYellowAdminSystem.deletedBookings.v1";
  const DELETED_EMPLOYEES_KEY = "aloYellowAdminSystem.deletedEmployees.v1";
  const DELETED_EXPENSES_KEY = "aloYellowAdminSystem.deletedExpenses.v1";
  const CLEAR_PENDING_KEY = "aloYellowAdminSystem.clearPending";
  const DATA_CLEARED_KEY = "aloYellowAdminSystem.dataCleared";
  const defaultSettings = { name: "Allo Yellow", primary: "#d7df01", accent: "#e6007e", navy: "#222222", payment: "cash", language: "ar", darkMode: false };
  let settings = (() => {
    try {
      const saved = JSON.parse(localStorage.getItem(SETTINGS_KEY)) || {};
      return {
        ...defaultSettings, ...saved,
        name: /^alo\s*yellow$/i.test(saved.name || "") ? defaultSettings.name : (saved.name || defaultSettings.name),
        primary: saved.primary?.toLowerCase() === "#e2ad00" ? defaultSettings.primary : (saved.primary || defaultSettings.primary),
        accent: saved.accent || defaultSettings.accent,
        navy: saved.navy?.toLowerCase() === "#071f2f" ? defaultSettings.navy : (saved.navy || defaultSettings.navy)
      };
    } catch { return { ...defaultSettings }; }
  })();
  const SESSION_KEY = "aloYellowAdminSystem.session.v2";
  const DATA_VERSION_KEY = "aloYellowAdminSystem.dataVersion";
  const defaultPricing = {
    categories: [
      { id: "small", name: "سيارة صغيرة (سيدان)" },
      { id: "medium", name: "سيارة وسط (جيب صغير)" },
      { id: "large", name: "سيارة كبيرة (عائلية)" }
    ],
    services: [
      { id: "external", name: "غسيل خارجي" },
      { id: "complete", name: "غسيل متكامل" },
      { id: "premium", name: "عناية بريميوم" },
      { id: "vip", name: "غسيل VIP داخل وخارج" }
    ],
    prices: {
      external: { small: 300, medium: 360, large: 420 },
      complete: { small: 450, medium: 480, large: 520 },
      premium: { small: 149, medium: null, large: null },
      vip: { small: null, medium: null, large: null }
    }
  };

  function applyOpeningPrices(value) {
    if (value.offers) return value;
    if (value.openingOffer || !value.prices) return value;
    const result = { ...value, prices: { ...value.prices }, openingOffer: {
      name: "عرض الافتتاح", date: "", enabled: true, prices: {}
    } };
    const initial = {
      external: { base: [300, 360, 420], offer: [197, 247, 297] },
      complete: { base: [450, 480, 520], offer: [317, 347, 417] }
    };
    for (const [serviceId, amounts] of Object.entries(initial)) {
      if (!value.services?.some(service => service.id === serviceId)) continue;
      result.prices[serviceId] = { ...result.prices[serviceId] };
      result.openingOffer.prices[serviceId] = {};
      ["small", "medium", "large"].forEach((categoryId, index) => {
        if (!value.categories?.some(category => category.id === categoryId)) return;
        result.prices[serviceId][categoryId] = amounts.base[index];
        result.openingOffer.prices[serviceId][categoryId] = amounts.offer[index];
      });
    }
    return result;
  }

  function migrateOffers(value) {
    if (!value || value.offers || !value.openingOffer) return value;
    const old = value.openingOffer;
    const end = old.date || "";
    const opening = { id: "opening", name: old.name || "عرض الافتتاح", start: end, end, enabled: Boolean(old.enabled && end), prices: old.prices || {} };
    const yearEnd = { id: "year-end", name: "تخفيضات نهاية العام", start: localDate(), end: "2026-12-31", enabled: true, datesVersion: 1, prices: {
      complete: { small: 267, medium: 307, large: 387 },
      external: { small: 167, medium: 207, large: 277 }
    }};
    const result = { ...value, offers: [opening, yearEnd] };
    delete result.openingOffer;
    return result;
  }

  function restoreVehicleCategories(value) {
    const restored = value && typeof value === "object" ? { ...value } : clone(defaultPricing);
    if (localStorage.getItem(DATA_CLEARED_KEY) === "1") return restored;
    if (!Array.isArray(restored.categories) || restored.categories.length === 0) {
      restored.categories = clone(defaultPricing.categories);
    }
    if (!Array.isArray(restored.services) || restored.services.length === 0) {
      restored.services = clone(defaultPricing.services);
      restored.prices = clone(defaultPricing.prices);
    }
    return migrateYearEndOffer(migrateOffers(applyOpeningPrices(restored)));
  }

  function migrateYearEndOffer(value) {
    const offer = value?.offers?.find(item => item.id === "year-end" || item.name === "تخفيضات نهاية العام");
    if (!offer || offer.datesVersion >= 1) return value;
    return {
      ...value,
      offers: value.offers.map(item => item === offer ? {
        ...item,
        start: item.start || localDate(),
        end: "2026-12-31",
        enabled: true,
        datesVersion: 1
      } : item)
    };
  }

  function readPricing() {
    try {
      const saved = JSON.parse(localStorage.getItem(STORAGE.pricing));
      if (!saved || !Array.isArray(saved.services) || !Array.isArray(saved.categories) || !saved.prices) return migrateOffers(applyOpeningPrices(clone(defaultPricing)));
      return restoreVehicleCategories(saved);
    } catch { return migrateOffers(applyOpeningPrices(clone(defaultPricing))); }
  }

  let pricing = readPricing();
  let services = pricing.services;
  let categories = pricing.categories;

  const statusLabels = {
    booked: "محجوز",
    cancelled: "ملغي",
    pending: "محجوز",
    confirmed: "محجوز",
    completed: "محجوز"
  };

  const roleLabels = { washer: "مختص غسيل", cashier: "كاشير / حجوزات", supervisor: "مشرف تشغيل" };
  const shiftLabels = { morning: "صباحية 8ص–4م", evening: "مسائية 4م–12ص", full: "وردية كاملة" };
  const paymentLabels = { cash: "نقداً", card: "بطاقة بنكية", wallet: "محفظة إلكترونية", instapay: "InstaPay" };
  const paymentStatusLabels = { paid: "مدفوع", unpaid: "غير مدفوع", unknown: "غير مسجل" };

  const viewMeta = {
    dashboard: ["الرئيسية", "ملخص تشغيل الشركة اليوم"],
    bookings: ["الحجوزات", "إضافة الحجوزات ومراجعتها وإصدار الفواتير أو إلغاؤها"],
    employees: ["الموظفون", "إدارة بيانات الفريق وحالة العمل"],
    reports: ["التقارير", "المؤشرات المالية والتشغيلية"],
    pricing: ["الأسعار والخدمات", "إدارة الخدمات وفئات السيارات وأسعارها"],
    offers: ["إنشاء وتعديل العروض", "إدارة أسعار العروض ومدتها وتفعيلها"],
    schedule: ["جدول المواعيد اليومي", "مراجعة الحجوزات والطاقة المتاحة لكل موعد"],
    expenses: ["تسجيل المصروفات", "متابعة مصروفات التشغيل وصافي الربح"],
    settings: ["إعدادات النظام", "تخصيص هوية النظام وتفضيلات التشغيل"]
  };

  const translations = {
    "الرئيسية":"Home", "الحجوزات":"Bookings", "الموظفون":"Employees", "التقارير":"Reports", "الأسعار والخدمات":"Services & pricing", "إعدادات النظام":"System settings",
    "ملخص تشغيل الشركة اليوم":"Today's operations overview", "إضافة الحجوزات ومراجعتها وإصدار الفواتير أو إلغاؤها":"Create, review, invoice, or cancel bookings", "إدارة بيانات الفريق وحالة العمل":"Manage team and work status", "المؤشرات المالية والتشغيلية":"Financial and operational metrics", "إدارة الخدمات وفئات السيارات وأسعارها":"Manage services, vehicle categories, and prices", "تخصيص هوية النظام وتفضيلات التشغيل":"Customize system identity and preferences",
    "حفظ سحابي":"Cloud sync", "+ حجز جديد":"+ New booking", "إعداد الأسعار والخدمات":"Service and pricing settings", "إضافة خدمة":"Add service", "إضافة فئة سيارة":"Add vehicle category", "إعدادات النظام":"System settings", "خصص هوية لوحة الإدارة وتفضيلات التشغيل.":"Customize the admin panel and operating preferences.",
    "هوية النظام":"System identity", "تظهر هذه الإعدادات في لوحة الإدارة لهذا المتصفح.":"These settings apply to the admin panel in this browser.", "اسم النظام":"System name", "اللون الأساسي":"Primary color", "اللون الأصفر":"Yellow", "اللون الوردي":"Pink", "لون القائمة الجانبية":"Sidebar color", "تفضيل التشغيل":"Default payment method", "نقداً":"Cash", "بطاقة بنكية":"Bank card", "محفظة إلكترونية":"Digital wallet", "حفظ الإعدادات":"Save settings", "إدارة البيانات":"Data management", "حذف الحجوزات والموظفين والأسعار وفئات السيارات من هذا النظام وقاعدة البيانات السحابية.":"Delete bookings, employees, prices, and vehicle categories from this system and cloud database.", "مسح كل بيانات النظام":"Clear all system data", "مدير النظام":"System admin", "موظف كاشير":"Cashier", "خروج":"Log out", "منطقة الفريق":"Team portal", "أهلاً بك من جديد":"Welcome back", "اسم المستخدم":"Username", "كلمة المرور":"Password", "دخول النظام":"Sign in",
    "الوضع الداكن":"Dark mode", "تشغيله على هذا الجهاز فقط":"Use dark mode on this device only",
    "لوحة التشغيل":"Operations", "واجهة العملاء":"Customer site", "فتح الموقع":"Open website", "ملخص الحجوزات والتحصيل اليوم":"Today's bookings and payments", "مركز التشغيل":"Operations center", "صباح الشغل المنظم 👋":"A well organized day 👋", "تابع حركة الحجوزات والتحصيل والفريق من مكان واحد.":"Track bookings, payments, and your team in one place.", "إضافة حجز سريع":"Quick booking", "حجوزات اليوم":"Today's bookings", "تحصيل اليوم":"Today's payments", "الموظفون النشطون":"Active employees", "حالة الفريق":"Team status", "المهام النشطة الآن.":"Active jobs right now.", "الإدارة":"Manage", "عرض الكل":"View all", "الحجوزات":"Bookings", "آخر الحجوزات وحالتها الحالية.":"Recent bookings and their status.", "لا توجد حجوزات":"No bookings", "غير معيّن":"Unassigned", "إضافة حجز":"Add booking", "إدارة بيانات الفريق وحالة العمل والمهام المسندة.":"Manage team profiles, availability, and assigned jobs.", "+ إضافة موظف":"+ Add employee", "التقارير":"Reports", "الأسعار والخدمات":"Services & pricing", "إضافة فئة سيارة":"Add vehicle category", "كل الحالات":"All statuses", "محجوز":"Booked", "ملغي":"Cancelled", "كل الموظفين":"All employees", "نشط":"Active", "موقوف":"Inactive", "بحث":"Search", "مسح الفلاتر":"Clear filters", "تعديل":"Edit", "إلغاء":"Cancel", "الفاتورة":"Invoice", "حفظ الحجز":"Save booking", "إلغاء الحجز":"Cancel booking", "إضافة موظف":"Add employee", "حفظ الموظف":"Save employee", "اسم العميل":"Customer name", "رقم الموبايل":"Mobile number", "رقم لوحة السيارة":"License plate", "نوع السيارة":"Vehicle type", "الخدمة":"Service", "التاريخ":"Date", "الوقت":"Time", "الموظف المسؤول":"Assigned employee", "طريقة الدفع":"Payment method", "الإجمالي المحسوب":"Calculated total", "ملاحظات":"Notes", "الاسم الكامل":"Full name", "الوظيفة":"Role", "منطقة العمل":"Work area", "الوردية":"Shift", "حالة الموظف":"Employee status", "تأكيد الإجراء":"Confirm action", "هل تريد المتابعة؟":"Do you want to continue?", "رجوع":"Go back", "تأكيد":"Confirm", "الرئيسية":"Home", "المؤشرات المالية والتشغيلية":"Financial and operational metrics"
  };
  translations["استعادة"] = "Restore";
  translations["حذف"] = "Delete";
  translations["حذف الحجز"] = "Delete booking";
  translations["حذف الحجز الملغي"] = "Delete cancelled booking";
  Object.assign(translations, {
    "إنشاء وتعديل العروض": "Create and edit offers", "إدارة أسعار العروض ومدتها وتفعيلها": "Manage offer prices, dates and activation",
    "حدد أسعار العرض ومدته وفعّله عند الحاجة.": "Set offer prices and dates, then enable when needed.",
    "إضافة عرض": "Add offer", "تاريخ البداية": "Start date", "تاريخ النهاية": "End date", "مدة العرض بالأيام": "Duration in days",
    "حفظ العرض": "Save offer", "تخفيضات نهاية العام": "Year end discounts",
    "سيارة صغيرة (سيدان)":"Small car (sedan)", "سيارة وسط (جيب صغير)":"Medium car (compact SUV)", "سيارة كبيرة (عائلية)":"Large family car",
    "غسيل خارجي":"Exterior wash", "غسيل متكامل":"Full wash", "عناية بريميوم":"Premium care", "غسيل VIP داخل وخارج":"VIP interior and exterior wash",
    "سيدان":"Sedan", "دفع رباعي":"SUV", "كبيرة":"Large", "مختص غسيل":"Car wash specialist", "كاشير / حجوزات":"Cashier / bookings", "مشرف تشغيل":"Operations supervisor",
    "صباحية 8ص–4م":"Morning, 8 AM–4 PM", "مسائية 4م–12ص":"Evening, 4 PM–12 AM", "وردية كاملة":"Full shift", "كاملة":"Full shift",
    "مدفوع":"Paid", "غير مدفوع":"Unpaid", "غير مسجل":"Not recorded", "غير محدد":"Not specified",
    "خدمة سابقة":"Previous service", "الرئيسية":"Home", "ملخص تشغيل الشركة اليوم":"Today's operations overview", "إضافة الحجوزات ومراجعتها وإصدار الفواتير أو إلغاؤها":"Create, review, invoice, or cancel bookings",
    "إدارة بيانات الفريق وحالة العمل":"Manage team and work status", "إدارة بيانات الفريق وحالة العمل والمهام المسندة.":"Manage team profiles, availability, and assigned jobs.",
    "إدارة الخدمات وفئات السيارات وأسعارها":"Manage services, vehicle categories, and prices", "تخصيص هوية النظام وتفضيلات التشغيل":"Customize system identity and preferences",
    "إعداد الأسعار والخدمات":"Service and pricing settings", "خصص هوية لوحة الإدارة وتفضيلات التشغيل.":"Customize the admin panel and operating preferences.",
    "اسمح بالنوافذ المنبثقة لفتح المستند":"Allow pop-ups to open the document", "تم نسخ تفاصيل المستند":"Document details copied", "تم نسخ تفاصيل الفاتورة":"Invoice details copied",
    "النظام الإداري":"Admin system", "تغيير اللغة":"Change language", "أقسام النظام":"System sections", "فتح القائمة":"Open menu", "تسجيل الخروج":"Log out", "مدير":"Admin",
    "مركز التشغيل":"Operations center", "صباح الشغل المنظم 👋":"A well-organized day 👋", "تابع حركة الحجوزات والتحصيل والفريق من مكان واحد.":"Track bookings, payments, and your team in one place.",
    "حجوزات اليوم":"Today's bookings", "لا توجد حجوزات":"No bookings", "لا توجد حجوزات اليوم":"No bookings today", "لا توجد حجوزات مطابقة":"No matching bookings",
    "لا توجد نتائج مطابقة":"No matching results", "لا يوجد مختصون نشطون":"No active specialists", "لا توجد مدفوعات خلال الفترة":"No payments in this period", "لا توجد بيانات خلال الفترة":"No data in this period",
    "تحصيل اليوم":"Today's payments", "من الحجوزات المدفوعة":"From paid bookings", "الموظفون النشطون":"Active employees", "متاحون للتعيين":"Available for assignment", "محجوزة":"booked", "نشطة":"active",
    "حالة الفريق":"Team status", "المهام النشطة الآن.":"Active jobs right now.", "في مهمة":"On a job", "متاح":"Available", "نشطون":"Active", "متاحون للعمل":"Available for work", "لديهم حجوزات نشطة":"Have active bookings", "الأعلى إنجازاً":"Top performer", "حسب الحجوزات المسجلة":"Based on recorded bookings",
    "آخر الحجوزات وحالتها الحالية.":"Latest bookings and their current status.", "عرض الكل":"View all", "رقم الحجز":"Booking number", "العميل":"Customer", "الخدمة والسيارة":"Service and vehicle", "الموعد":"Appointment", "الموظف":"Employee", "الإجمالي":"Total", "الدفع":"Payment", "حالة الحجز":"Booking status", "الإجراءات":"Actions", "البيانات محفوظة في هذا المتصفح":"Data is saved in this browser",
    "من تاريخ":"From date", "إلى تاريخ":"To date", "عرض التقرير":"View report", "خلال الفترة":"For this period", "حجوزات مدفوعة":"Paid bookings", "من إجمالي الحجوزات":"Of all bookings", "الإلغاءات":"Cancellations", "حجز ملغي":"Cancelled booking",
    "توزيع الحجوزات حسب الخدمة.":"Bookings by service.", "أداء الموظفين":"Employee performance", "عدد الحجوزات وقيمة المبالغ المدفوعة.":"Booking count and paid totals.", "طرق الدفع":"Payment methods", "عدد الحجوزات والمبالغ المدفوعة لكل طريقة.":"Bookings and amounts paid by method.", "فئات السيارات":"Vehicle categories", "عدد الحجوزات حسب الفئة.":"Bookings by category.",
    "إجمالي الفريق":"Total team", "نشطون":"Active", "في مهمة":"On a job", "تفعيل":"Activate", "إيقاف":"Pause", "نقطة الحجز":"Booking details", "حجز محفوظ":"Saved booking", "إضافة موظف جديد":"Add new employee", "تعديل الحجز":"Edit booking", "تعديل بيانات الموظف":"Edit employee details", "تصدير Excel":"Export Excel", "تصدير PDF":"Export PDF",
    "+ إضافة حجز":"+ Add booking", "إجمالي الحجوزات":"Total bookings", "الإيرادات":"Revenue", "الخدمات":"Services", "ج.م":"EGP", "نسبة الحجوزات المدفوعة":"Paid booking rate", "ملخص مالي وتشغيلي للفترة المحددة.":"Financial and operational summary for the selected period.", "إضافة الحجوزات ومراجعتها وإصدار الفواتير أو إلغاؤها.":"Create, review, invoice, or cancel bookings.",
    "تاريخ الحجز":"Booking date", "فاتورة الحجز":"Booking invoice", "خدمة غسيل السيارات من Allo Yellow":"Allo Yellow car wash service", "شعار Allo Yellow":"Allo Yellow logo", "ابحث بالعميل أو الهاتف أو رقم الحجز أو اللوحة":"Search by customer, phone, booking number, or plate", "ابحث بالاسم أو الهاتف أو المنطقة":"Search by name, phone, or area", "01012345678 أو +20 10 1234 5678":"01012345678 or +20 10 1234 5678", "أ ب ج ١٢٣٤":"A B C 1234", "محمد أحمد":"Mohamed Ahmed", "0 حجز":"0 bookings", "0 ج.م":"EGP 0",
    "تُستخدم الأسعار الجديدة للحجوزات الجديدة فقط. تبقى أسعار الحجوزات السابقة محفوظة.":"New prices apply to new bookings only. Existing bookings keep their original prices.", "الخانة الفارغة تعني أن السعر لم يُعتمد بعد.":"An empty field means the price has not been set.",
    "إدارة الخدمات وفئات السيارات وأسعارها":"Manage services, vehicle categories, and prices", "تظهر هذه الإعدادات في لوحة الإدارة لهذا المتصفح.":"These settings apply to the admin panel in this browser.",
    "اللون الأصفر":"Yellow", "اللون الوردي":"Pink", "تفضيل التشغيل":"Default payment method", "نقداً":"Cash", "بطاقة بنكية":"Bank card", "محفظة إلكترونية":"Digital wallet", "حفظ الإعدادات":"Save settings", "إدارة البيانات":"Data management",
    "حذف الحجوزات والموظفين والأسعار وفئات السيارات من هذا النظام وقاعدة البيانات السحابية.":"Delete bookings, employees, prices, and vehicle categories from this system and cloud database.", "مسح كل بيانات النظام":"Clear all system data",
    "أهلاً بك من جديد":"Welcome back", "سجّل الدخول لإدارة الحجوزات والموظفين والتقارير اليومية.":"Sign in to manage bookings, employees, and daily reports.", "اسم المستخدم":"Username", "كلمة المرور":"Password", "دخول النظام":"Sign in", "يتم التحقق من بيانات الدخول على الخادم، وتُحفظ بيانات التشغيل في قاعدة البيانات.":"Your sign-in is verified by the server, and operational data is saved to the database.",
    "لوحة التشغيل":"Operations panel", "واجهة العملاء":"Customer site", "حفظ سحابي":"Cloud sync", "إضافة حجز سريع":"Quick booking", "إضافة حجز":"Add booking", "+ حجز جديد":"+ New booking", "+ إضافة موظف":"+ Add employee", "إضافة فئة سيارة":"Add vehicle category", "كل الحالات":"All statuses", "كل الموظفين":"All employees", "بحث":"Search", "مسح الفلاتر":"Clear filters", "تعديل":"Edit", "إلغاء":"Cancel", "الفاتورة":"Invoice", "حفظ الحجز":"Save booking", "إلغاء الحجز":"Cancel booking", "حفظ PDF":"Save PDF",
    "اسم العميل":"Customer name", "رقم الموبايل":"Mobile number", "رقم لوحة السيارة":"License plate", "نوع السيارة":"Vehicle type", "الخدمة":"Service", "التاريخ":"Date", "الوقت":"Time", "الموظف المسؤول":"Assigned employee", "طريقة الدفع":"Payment method", "الإجمالي المحسوب":"Calculated total", "ملاحظات":"Notes", "الاسم الكامل":"Full name", "الوظيفة":"Role", "منطقة العمل":"Work area", "الوردية":"Shift", "حالة الموظف":"Employee status", "نشط ومتاح للتعيين":"Active and available for assignment", "تأكيد الإجراء":"Confirm action", "هل تريد المتابعة؟":"Do you want to continue?", "رجوع":"Back", "تأكيد":"Confirm", "إضافة حجز جديد":"Add new booking", "بيانات العميل":"Customer details", "تفاصيل الحجز":"Booking details", "فريق العمل":"Team", "إضافة موظف":"Add employee", "إضافة موظف جديد":"Add new employee", "إغلاق":"Close",
    "لغة الفاتورة":"Invoice language", "العربية":"Arabic", "العودة للنظام":"Back to system", "حفظ أو طباعة PDF":"Save or print PDF", "مشاركة التفاصيل":"Share details", "لحفظ الفاتورة PDF: اضغط «حفظ أو طباعة PDF»، ثم اختر حفظ كـ PDF أو حفظ في الملفات.":"To save the invoice as a PDF, choose Save or print PDF, then Save as PDF or save it to your files.",
    "صباحية 8ص–4م":"Morning, 8 AM–4 PM", "مسائية 4م–12ص":"Evening, 4 PM–12 AM", "أي تعليمات إضافية للحجز":"Any extra booking instructions", "سعر الحجز محفوظ كما سُجل أول مرة":"The booking price is saved as originally entered", "يُحسب السعر من الإعدادات":"Price is calculated from settings",
    "تعذر حفظ التغييرات على الخادم":"Could not save changes to the server", "تم تصدير ملف Excel":"Excel file exported", "تم تفعيل الوضع الداكن على هذا الجهاز":"Dark mode enabled on this device", "تم إيقاف الوضع الداكن على هذا الجهاز":"Dark mode disabled on this device", "تم حفظ إعدادات النظام":"System settings saved",
    "حذف فئة السيارة وأسعارها من الخيارات الجديدة؟ الحجوزات السابقة محفوظة.":"Delete this vehicle category and its prices from new options? Existing bookings are kept.", "حذف هذه الخدمة من قائمة الأسعار؟ الحجوزات السابقة محفوظة.":"Delete this service from the price list? Existing bookings are kept.",
    "اسم الخدمة الجديدة:":"New service name:", "هذه الخدمة موجودة بالفعل":"This service already exists", "اسم فئة السيارة:":"Vehicle category name:", "هذه الفئة موجودة بالفعل":"This category already exists", "اكتب رقمًا من 7 إلى 15 رقمًا، ويمكن إضافة مفتاح الدولة":"Enter 7 to 15 digits; you can include the country code", "لم يُحدد سعر هذه الخدمة لفئة السيارة المختارة":"No price is set for this service and vehicle category", "أكمل بيانات الحجز المطلوبة":"Complete the required booking details", "اكتب رقم موبايل مصري صحيح للموظف":"Enter a valid Egyptian mobile number for the employee", "أكمل اسم الموظف ومنطقة العمل":"Complete the employee name and work area", "تم تحديث الموظف":"Employee updated", "تمت إضافة الموظف":"Employee added", "تعذر الاتصال بالخادم، سجّل الدخول مجدداً عند عودة الاتصال.":"Could not connect to the server. Sign in again when the connection returns.", "تعذر الاتصال بالخادم. افتح التطبيق من رابط الاستضافة.":"Could not connect to the server. Open the app from its hosted URL.", "اسم المستخدم أو كلمة المرور غير صحيحة.":"Incorrect username or password.", "تعذر الاتصال بالخادم.":"Could not connect to the server.", "مرحباً":"Welcome"
  });

  Object.assign(translations, {
    "جدول المواعيد اليومي":"Daily schedule", "مراجعة الحجوزات والطاقة المتاحة لكل موعد":"Review bookings and available capacity for each time slot", "جدول المواعيد":"Schedule", "اختر اليوم لمراجعة الحجوزات والطاقة المتاحة لكل موعد.":"Choose a day to review bookings and availability.", "اليوم":"Day", "متاح":"Available", "ممتلئ":"Full", "حجز في الموعد":"Book this slot", "حجوزات في هذا اليوم":"bookings on this day", "فترة نصف ساعة متاحة":"available half-hour slots", "مختصين نشطين":"active wash specialists", "متاحين":"available", "لا يوجد":"None", "تسجيل المصروفات":"Expenses", "متابعة مصروفات التشغيل وصافي الربح":"Track operating expenses and net profit", "المصروفات":"Expenses", "سجّل المصروفات لمتابعة صافي التشغيل في التقارير.":"Record costs to track net operating profit in reports.", "وصف المصروف":"Expense description", "مثال: مواد تنظيف":"Example: cleaning supplies", "المبلغ (ج.م)":"Amount (EGP)", "تسجيل المصروف":"Add expense", "التاريخ":"Date", "الوصف":"Description", "المبلغ":"Amount", "الإجراء":"Action", "مصروف":"expense", "مصروفات":"expenses", "لا توجد مصروفات مسجلة":"No expenses recorded", "صافي التشغيل":"Net operating", "الإيرادات ناقص المصروفات":"Revenue minus expenses", "حذف هذا المصروف؟":"Delete this expense?", "حذف الموظف":"Remove employee", "تم تسجيل المصروف":"Expense recorded", "تم حذف المصروف":"Expense deleted", "هذا الموظف لديه حجز آخر في نفس الفترة.":"This employee already has a booking during that time.", "لا توجد فترات متاحة":"No available slots"
  });

  Object.assign(translations, {
    "عرض الافتتاح": "Opening offer", "اسم العرض": "Offer name", "تاريخ الافتتاح": "Opening date", "تفعيل العرض": "Enable offer",
    "يطبق سعر العرض على الحجوزات التي يوافق موعدها تاريخ الافتتاح.": "Offer prices apply to bookings scheduled for the opening date.",
    "حدد تاريخ الافتتاح لتفعيل العرض.": "Select the opening date to activate the offer.", "العرض متوقف": "Offer disabled",
    "الأساسي": "Base", "سعر الافتتاح": "Opening offer", "خصومات العروض": "Offer discounts", "السعر الأساسي": "Base price", "العرض": "Offer", "الخصم": "Discount"
  });

  function applySettings() {
    document.documentElement.dataset.theme = settings.darkMode ? "dark" : "light";
    document.documentElement.style.setProperty("--gold", settings.primary);
    document.documentElement.style.setProperty("--gold-2", tintColor(settings.primary));
    document.documentElement.style.setProperty("--pink", settings.accent || defaultSettings.accent);
    document.documentElement.style.setProperty("--pink-dark", darkenColor(settings.accent || defaultSettings.accent));
    document.documentElement.style.setProperty("--navy", settings.darkMode ? "#171717" : settings.navy);
    document.title = `${settings.name} | ${settings.language === "ar" ? "النظام الإداري" : "Admin system"}`;
    document.querySelectorAll("[data-brand-name]").forEach(node => node.textContent = settings.name);
    document.documentElement.lang = settings.language === "ar" ? "ar-EG-u-nu-latn" : "en-EG-u-nu-latn";
    document.documentElement.dir = settings.language === "ar" ? "rtl" : "ltr";
    document.getElementById("languageToggle").textContent = settings.language === "ar" ? "English" : "العربية";
    document.getElementById("languageToggle").setAttribute("aria-label", settings.language === "ar" ? "Change language" : "تغيير اللغة");
    translateContent(document.body);
    document.querySelectorAll("[data-currency-symbol]").forEach(node => { node.textContent = settings.language === "en" ? "EGP" : "ج"; });
    updateClock();
    const nameInput = document.getElementById("systemName");
    if (nameInput && document.activeElement !== nameInput) nameInput.value = settings.name;
    const primaryInput = document.getElementById("primaryColor"); if (primaryInput) primaryInput.value = settings.primary;
    const accentInput = document.getElementById("accentColor"); if (accentInput) accentInput.value = settings.accent || defaultSettings.accent;
    const navyInput = document.getElementById("navyColor"); if (navyInput) navyInput.value = settings.navy;
    const paymentInput = document.getElementById("defaultPayment"); if (paymentInput) paymentInput.value = settings.payment || "cash";
    const darkModeToggle = document.getElementById("darkModeToggle"); if (darkModeToggle) darkModeToggle.checked = Boolean(settings.darkMode);
  }

  function localizedText(value, language = settings.language) {
    const text = String(value ?? "");
    const trimmed = text.trim();
    if (!trimmed) return text;
    let translated = trimmed;
    if (String(language).startsWith("en")) translated = translations[trimmed] || trimmed;
    else translated = Object.keys(translations).find(key => translations[key] === trimmed) || trimmed;
    return text.replace(trimmed, translated);
  }

  function translateContent(root) {
    if (!root) return;
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    let node;
    while ((node = walker.nextNode())) {
      if (["SCRIPT", "STYLE"].includes(node.parentElement?.tagName)) continue;
      const language = node.parentElement?.closest("[lang]")?.getAttribute("lang") || settings.language;
      const next = localizedText(node.nodeValue, language);
      if (next !== node.nodeValue) node.nodeValue = next;
    }
    const elements = root.querySelectorAll ? [root, ...root.querySelectorAll("*")] : [];
    elements.forEach(element => {
      ["placeholder", "aria-label", "title", "alt", "data-label"].forEach(attribute => {
        if (!element.hasAttribute?.(attribute)) return;
        const current = element.getAttribute(attribute);
        const language = element.closest("[lang]")?.getAttribute("lang") || settings.language;
        const next = localizedText(current, language);
        if (next !== current) element.setAttribute(attribute, next);
      });
    });
  }

  function translate(value) { return localizedText(value); }

  function formatDigits(value) { return String(value ?? "").replace(/[٠-٩۰-۹]/g, digit => String("٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹".indexOf(digit) % 10)); }

  function formatMoney(value) {
    const amount = new Intl.NumberFormat(settings.language === "en" ? "en-EG-u-nu-latn" : "ar-EG-u-nu-latn", { maximumFractionDigits: 2 }).format(Number(value) || 0);
    return `${amount} ${settings.language === "en" ? "EGP" : "ج.م"}`;
  }

  function formatCount(value, singularAr, pluralAr, singularEn, pluralEn = singularEn) {
    const amount = new Intl.NumberFormat("en-EG-u-nu-latn").format(Number(value) || 0);
    return `${amount} ${settings.language === "en" ? (Number(value) === 1 ? singularEn : pluralEn) : (Number(value) === 1 ? singularAr : pluralAr)}`;
  }

  function tintColor(hex) {
    const values = hex.match(/[0-9a-f]{2}/gi)?.map(value => parseInt(value, 16)) || [255, 216, 77];
    return `#${values.map(value => Math.round(value + (255 - value) * .3).toString(16).padStart(2, "0")).join("")}`;
  }

  function darkenColor(hex) {
    const values = hex.match(/[0-9a-f]{2}/gi)?.map(value => Math.max(0, Math.round(parseInt(value, 16) * .86))) || [201, 0, 109];
    return `#${values.map(value => value.toString(16).padStart(2, "0")).join("")}`;
  }

  const defaultEmployees = [
    { id: "EMP-1001", name: "أحمد محمود", phone: "01012345678", role: "washer", zone: "مدينة نصر", shift: "morning", active: true },
    { id: "EMP-1002", name: "محمود سامي", phone: "01123456789", role: "washer", zone: "التجمع الخامس", shift: "evening", active: true },
    { id: "EMP-1003", name: "نورهان علي", phone: "01234567890", role: "cashier", zone: "القاهرة", shift: "full", active: true },
    { id: "EMP-1004", name: "كريم حسن", phone: "01512345678", role: "supervisor", zone: "مصر الجديدة", shift: "morning", active: false }
  ];

  let session = readSession();
  let serverRevision = 0;
  let remoteReady = false;
  let syncTimer = 0;
  let syncQueue = Promise.resolve();
  let deletedEmployeeIds = new Set(readStore(DELETED_EMPLOYEES_KEY, []).filter(id => typeof id === "string"));
  let employees = readStore(STORAGE.employees, defaultEmployees).filter(employee => !deletedEmployeeIds.has(employee.id));
  let bookings = migrateBookings(readStore(STORAGE.bookings, createSeedBookings()));
  let expenses = readStore(STORAGE.expenses, []);
  let deletedExpenseIds = new Set(readStore(DELETED_EXPENSES_KEY, []).filter(id => typeof id === "string"));
  let deletedBookingIds = new Set(readStore(DELETED_BOOKINGS_KEY, []).filter(id => typeof id === "string"));
  let activeView = "dashboard";
  let activeInvoiceId = "";
  let confirmCallback = null;
  let toastTimer = 0;

  function localDate(offset = 0) {
    const date = new Date();
    date.setDate(date.getDate() + offset);
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, "0");
    const day = String(date.getDate()).padStart(2, "0");
    return `${year}-${month}-${day}`;
  }

  function createSeedBookings() {
    return [
      { id: "AY-26001", customer: "محمد أحمد", phone: "01000000001", plate: "أ ب ج ١٢٣٤", location: "مدينة نصر، القاهرة", vehicle: "سيدان", serviceId: "complete", serviceName: "غسيل متكامل", date: localDate(0), time: "10:30", employeeId: "EMP-1001", payment: "cash", total: 89, notes: "", status: "confirmed", createdAt: new Date().toISOString() },
      { id: "AY-26002", customer: "سارة علي", phone: "01100000002", plate: "س ن ر ٥٦٧٨", location: "التجمع الخامس", vehicle: "دفع رباعي", serviceId: "premium", serviceName: "عناية بريميوم", date: localDate(0), time: "13:00", employeeId: "", payment: "card", total: 169, notes: "الاتصال قبل الوصول", status: "pending", createdAt: new Date().toISOString() },
      { id: "AY-26003", customer: "أحمد خالد", phone: "01200000003", plate: "م د ص ٩٨٧٦", location: "مصر الجديدة", vehicle: "سيدان", serviceId: "external", serviceName: "غسيل خارجي", date: localDate(0), time: "09:00", employeeId: "EMP-1002", payment: "wallet", total: 55, notes: "", status: "completed", createdAt: new Date(Date.now() - 3600000).toISOString() },
      { id: "AY-26004", customer: "ياسمين حسن", phone: "01500000004", plate: "ر هـ و ٤٣٢١", location: "المعادي", vehicle: "كبيرة", serviceId: "complete", serviceName: "غسيل متكامل", date: localDate(-1), time: "17:30", employeeId: "EMP-1001", payment: "cash", total: 124, notes: "", status: "completed", createdAt: new Date(Date.now() - 86400000).toISOString() },
      { id: "AY-26005", customer: "عمر سامي", phone: "01000000005", plate: "ط ع ل ٢٤٦٨", location: "الزمالك", vehicle: "سيدان", serviceId: "external", serviceName: "غسيل خارجي", date: localDate(-2), time: "12:00", employeeId: "", payment: "cash", total: 55, notes: "", status: "cancelled", createdAt: new Date(Date.now() - 172800000).toISOString() }
    ];
  }

  function clone(value) { return JSON.parse(JSON.stringify(value)); }

  function readStore(key, fallback) {
    try {
      const value = JSON.parse(localStorage.getItem(key));
      return Array.isArray(value) ? value : clone(fallback);
    } catch {
      return clone(fallback);
    }
  }

  function writeStore(key, value) {
    localStorage.setItem(key, JSON.stringify(value));
    scheduleRemoteSync();
  }

  function migrateBookings(records) {
    let changed = false;
    records.forEach(booking => {
      if (!booking || typeof booking !== "object") return;
      if (!["booked", "cancelled"].includes(booking.status)) {
        if (booking.status && !booking.legacyStatus) booking.legacyStatus = booking.status;
        booking.status = booking.status === "cancelled" ? "cancelled" : "booked";
        changed = true;
      }
      if (!booking.paymentStatus) {
        booking.paymentStatus = "unknown";
        changed = true;
      }
      if (booking.employeeId && !booking.employeeName) {
        booking.employeeName = employees.find(employee => employee.id === booking.employeeId)?.name || "";
        if (booking.employeeName) changed = true;
      }
    });
    if (changed) writeStore(STORAGE.bookings, records);
    localStorage.setItem(DATA_VERSION_KEY, "2");
    return records;
  }

  function isPaidBooking(booking) {
    return booking.paymentStatus === "paid" && booking.status !== "cancelled";
  }

  function readSession() {
    try {
      const value = JSON.parse(sessionStorage.getItem(SESSION_KEY));
      return value && value.token && ["admin", "cashier"].includes(value.role) ? value : null;
    } catch { return null; }
  }

  function apiFetch(path, options = {}) {
    return fetch(path, { ...options, headers: {
      "Content-Type": "application/json",
      Authorization: "Bearer " + (session?.token || ""),
      ...(options.headers || {})
    }});
  }

  function appState() { return { bookings, employees, pricing, expenses, deletedBookingIds: [...deletedBookingIds], deletedExpenseIds: [...deletedExpenseIds], deletedEmployeeIds: [...deletedEmployeeIds] }; }

  function scheduleRemoteSync() {
    if (!session?.token || !remoteReady) return;
    clearTimeout(syncTimer);
    syncTimer = setTimeout(() => {
      syncQueue = syncQueue.then(pushRemoteState).catch(() => showToast("تعذر حفظ التغييرات على الخادم"));
    }, 300);
  }

  async function pushRemoteState() {
    if (!session?.token) return;
    const response = await apiFetch("/api/state", { method: "PUT", body: JSON.stringify({ revision: serverRevision, data: appState() }) });
    if (response.status === 409) {
      await loadRemoteState(true);
      if (localStorage.getItem(CLEAR_PENDING_KEY) === "1") return pushRemoteState();
      return;
    }
    if (!response.ok) throw new Error("remote_save_failed");
    const result = await response.json();
    serverRevision = Number(result.revision) || serverRevision + 1;
    localStorage.removeItem(CLEAR_PENDING_KEY);
  }

  function mergeById(remoteRows, localRows, excludedIds = []) {
    const excluded = new Set(excludedIds);
    const merged = new Map((remoteRows || []).filter(row => !excluded.has(row.id)).map(row => [row.id, row]));
    (localRows || []).filter(row => !excluded.has(row.id)).forEach(row => { if (!merged.has(row.id)) merged.set(row.id, row); });
    return [...merged.values()];
  }

  async function loadRemoteState(importLocal = false) {
    const response = await apiFetch("/api/state");
    if (!response.ok) throw new Error("remote_load_failed");
    const result = await response.json();
    serverRevision = Number(result.revision) || 0;
    if (!result.data) {
      remoteReady = true;
      scheduleRemoteSync();
      return;
    }
    const local = appState(), remote = result.data;
    if (localStorage.getItem(CLEAR_PENDING_KEY) === "1" && session?.role === "admin") {
      bookings = []; employees = []; expenses = []; deletedExpenseIds = new Set(); deletedEmployeeIds = new Set(); pricing = { categories: [], services: [], prices: {} }; services = pricing.services; categories = pricing.categories;
      localStorage.setItem(STORAGE.bookings, "[]"); localStorage.setItem(STORAGE.employees, "[]"); localStorage.setItem(DELETED_EMPLOYEES_KEY, "[]"); localStorage.setItem(STORAGE.expenses, "[]"); localStorage.setItem(DELETED_EXPENSES_KEY, "[]"); localStorage.setItem(STORAGE.pricing, JSON.stringify(pricing));
      remoteReady = true; scheduleRemoteSync(); return;
    }
    deletedBookingIds = new Set([...deletedBookingIds, ...(Array.isArray(remote.deletedBookingIds) ? remote.deletedBookingIds : [])]);
    deletedExpenseIds = new Set([...deletedExpenseIds, ...(Array.isArray(remote.deletedExpenseIds) ? remote.deletedExpenseIds : [])]);
    expenses = mergeById(remote.expenses, local.expenses, [...deletedExpenseIds]);
    localStorage.setItem(STORAGE.expenses, JSON.stringify(expenses));
    localStorage.setItem(DELETED_EXPENSES_KEY, JSON.stringify([...deletedExpenseIds]));
    localStorage.setItem(DELETED_BOOKINGS_KEY, JSON.stringify([...deletedBookingIds]));
    bookings = mergeById(remote.bookings, local.bookings, [...deletedBookingIds]);
    deletedEmployeeIds = new Set([...deletedEmployeeIds, ...(Array.isArray(remote.deletedEmployeeIds) ? remote.deletedEmployeeIds : [])]);
    employees = mergeById(remote.employees, local.employees, [...deletedEmployeeIds]);
    localStorage.setItem(DELETED_EMPLOYEES_KEY, JSON.stringify([...deletedEmployeeIds]));
    let employeeSnapshotsUpdated = false;
    bookings.forEach(booking => {
      if (booking.employeeId && !booking.employeeName) {
        booking.employeeName = employees.find(employee => employee.id === booking.employeeId)?.name || "";
        if (booking.employeeName) employeeSnapshotsUpdated = true;
      }
    });
    const migrateOffer = session?.role === "admin" && remote.pricing && !remote.pricing.offers && !localStorage.getItem(CLEAR_PENDING_KEY);
    const migrateYearEndDates = session?.role === "admin" && remote.pricing?.offers?.some(item => (item.id === "year-end" || item.name === "تخفيضات نهاية العام") && item.datesVersion < 1);
    if (migrateOffer) pricing = restoreVehicleCategories(remote.pricing);
    else if (remote.pricing?.offers || remote.pricing?.openingOffer) pricing = restoreVehicleCategories(remote.pricing);
    else if (importLocal && session?.role === "admin") pricing = restoreVehicleCategories(local.pricing || remote.pricing);
    else pricing = remote.pricing || local.pricing;
    services = pricing.services; categories = pricing.categories;
    localStorage.setItem(STORAGE.bookings, JSON.stringify(bookings));
    localStorage.setItem(STORAGE.employees, JSON.stringify(employees));
    localStorage.setItem(STORAGE.pricing, JSON.stringify(pricing));
    remoteReady = true;
    if (migrateOffer || migrateYearEndDates || employeeSnapshotsUpdated || importLocal || !remote.pricing?.categories?.length || !remote.pricing?.services?.length || bookings.length !== (remote.bookings || []).length || employees.length !== (remote.employees || []).length || deletedEmployeeIds.size !== (remote.deletedEmployeeIds || []).length || expenses.length !== (remote.expenses || []).length || deletedExpenseIds.size !== (remote.deletedExpenseIds || []).length) scheduleRemoteSync();
  }

  function setSession(value) {
    session = value;
    if (value) sessionStorage.setItem(SESSION_KEY, JSON.stringify(value));
    else { sessionStorage.removeItem(SESSION_KEY); remoteReady = false; }
  }

  function escapeHtml(value = "") {
    return String(value).replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&#039;");
  }

  function normalizeCustomerPhone(value) {
    const digits = "٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹";
    const normalized = String(value || "").replace(/[٠-٩۰-۹]/g, digit => String(digits.indexOf(digit) % 10));
    const compact = normalized.trim().replace(/[\s().-]/g, "");
    return /^\+?\d{7,15}$/.test(compact) ? compact : "";
  }

  function showToast(message) {
    const toast = document.getElementById("toast");
    toast.textContent = localizedText(message);
    toast.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toast.classList.remove("show"), 2800);
  }

  function employeeById(id) { return employees.find(employee => employee.id === id) || null; }
  function serviceById(id) { return services.find(service => service.id === id) || services[0] || null; }
  function categoryById(id) { return categories.find(category => category.id === id) || null; }
  function categoryIdFor(value) {
    const known = categories.find(category => category.id === value || category.name === value);
    if (known) return known.id;
    const legacyMap = { "سيدان": "small", "دفع رباعي": "medium", "كبيرة": "large" };
    return legacyMap[value] || "";
  }
  function savePricing() {
    localStorage.removeItem(DATA_CLEARED_KEY);
    localStorage.setItem(STORAGE.pricing, JSON.stringify(pricing));
    scheduleRemoteSync();
  }
  function configuredPrice(serviceId, categoryId) {
    const value = pricing.prices?.[serviceId]?.[categoryId];
    return Number.isFinite(Number(value)) && value !== null && value !== "" ? Number(value) : null;
  }
  function bookingPrice(serviceId, categoryId, date) {
    const base = configuredPrice(serviceId, categoryId);
    const offer = (pricing.offers || []).find(item => item.enabled && item.start && item.end && date >= item.start && date <= item.end);
    const raw = offer?.prices?.[serviceId]?.[categoryId];
    const discounted = raw !== null && raw !== undefined && raw !== "" ? Number(raw) : null;
    const applied = Boolean(base !== null && discounted !== null && Number.isFinite(discounted) && discounted >= 0 && discounted < base);
    return { base, total: applied ? discounted : base, discount: applied ? Math.round((base - discounted) * 100) / 100 : 0, offerName: applied ? (offer.name || "عرض الافتتاح") : "" };
  }
  function bookingById(id) { return bookings.find(booking => booking.id === id) || null; }
  function employeeName(id, snapshot = "") { return employeeById(id)?.name || snapshot || "غير معيّن"; }

  function activeJobs(employeeId) {
    return bookings.filter(booking => booking.employeeId === employeeId && booking.status === "booked").length;
  }

  function completedJobs(employeeId, source = bookings) {
    return source.filter(booking => booking.employeeId === employeeId && booking.status === "booked");
  }

  function formatDate(dateValue) {
    if (!dateValue) return "غير محدد";
    const date = new Date(`${dateValue}T12:00:00`);
    return date.toLocaleDateString(settings.language === "en" ? "en-GB-u-nu-latn" : "ar-EG-u-nu-latn", { day: "numeric", month: "short", year: "numeric" });
  }

  function updateClock() {
    document.getElementById("currentDate").textContent = new Date().toLocaleDateString(settings.language === "ar" ? "ar-EG-u-nu-latn" : "en-US-u-nu-latn", { weekday: "long", day: "numeric", month: "long" });
  }

  function applySession() {
    if (!session) {
      document.getElementById("loginView").hidden = false;
      document.getElementById("appShell").hidden = true;
      return;
    }
    document.getElementById("loginView").hidden = true;
    document.getElementById("appShell").hidden = false;
    const isAdmin = session.role === "admin";
    document.querySelectorAll("[data-admin-only]").forEach(element => { element.hidden = !isAdmin; });
    document.getElementById("sessionName").textContent = session.name;
    document.getElementById("sessionRole").textContent = isAdmin ? "مدير النظام" : "موظف كاشير";
    document.getElementById("userAvatar").textContent = session.name.charAt(0);
    if (!isAdmin && ["employees", "reports", "pricing", "offers", "settings", "schedule", "expenses"].includes(activeView)) activeView = "dashboard";
    switchView(activeView);
    renderAll();
  }

  function switchView(view) {
    if (!viewMeta[view]) view = "dashboard";
    if (session?.role !== "admin" && ["employees", "reports", "pricing", "offers", "settings", "schedule", "expenses"].includes(view)) view = "dashboard";
    activeView = view;
    document.querySelectorAll("[data-view]").forEach(button => button.classList.toggle("active", button.dataset.view === view));
    document.querySelectorAll("[data-view-panel]").forEach(panel => {
      const selected = panel.dataset.viewPanel === view;
      panel.hidden = !selected;
      panel.classList.toggle("active", selected);
    });
    document.getElementById("pageTitle").textContent = viewMeta[view][0];
    document.getElementById("pageSubtitle").textContent = viewMeta[view][1];
    if (view === "reports") renderReports();
    if (view === "schedule") renderSchedule();
    if (view === "expenses") renderExpenses();
    if (view === "pricing") renderPricing();
    if (view === "offers") renderOffers();
    applySettings();
    window.scrollTo({ top: 0, behavior: "auto" });
  }

  function renderAll() {
    renderOffers();
    renderDashboard();
    renderBookings();
    renderEmployees();
    renderReports();
    renderExpenses();
    renderSchedule();
    renderPricing();
    populateBookingOptions();
    applySettings();
  }

  function renderDashboard() {
    const todayBookings = bookings.filter(booking => booking.date === localDate());
    const revenue = todayBookings.filter(isPaidBooking).reduce((sum, booking) => sum + Number(booking.total || 0), 0);
    const activeEmployees = employees.filter(employee => employee.active);
    document.getElementById("dashToday").textContent = formatDigits(todayBookings.length);
    document.getElementById("dashRevenue").textContent = formatMoney(revenue);
    document.getElementById("dashEmployees").textContent = formatDigits(activeEmployees.length);
    const bookedToday = todayBookings.filter(item => item.status === "booked").length;
    document.getElementById("dashTodayHint").textContent = todayBookings.length ? formatCount(bookedToday, "حجز محجوز", "حجوزات محجوزة", "booked booking", "booked bookings") : "لا توجد حجوزات";
    document.getElementById("dashEmployeesHint").textContent = formatCount(activeEmployees.filter(item => item.role === "washer" && activeJobs(item.id) === 0).length, "متاح للتعيين", "متاحون للتعيين", "available for assignment");

    const dashboardList = document.getElementById("dashboardBookings");
    const latest = [...todayBookings].sort((a, b) => a.time.localeCompare(b.time)).slice(0, 6);
    dashboardList.innerHTML = latest.length ? latest.map(booking => `
      <div class="compact-row">
        <span class="compact-icon">${escapeHtml(formatDigits(booking.time))}</span>
        <span><strong>${escapeHtml(formatDigits(booking.customer))}</strong><small>${escapeHtml(formatDigits(booking.serviceName))} · ${escapeHtml(formatDigits(booking.vehicle))}</small></span>
        <span class="compact-meta"><b>${statusLabels[booking.status]}</b><small>${escapeHtml(formatDigits(employeeName(booking.employeeId, booking.employeeName)))}</small></span>
      </div>`).join("") : '<div class="empty-box">لا توجد حجوزات اليوم</div>';

    const teamList = document.getElementById("dashboardTeam");
    const washers = employees.filter(employee => employee.active && employee.role === "washer");
    teamList.innerHTML = washers.length ? washers.map(employee => {
      const jobs = activeJobs(employee.id);
      return `<div class="compact-row"><span class="team-avatar">${escapeHtml(employee.name.charAt(0))}</span><span><strong>${escapeHtml(employee.name)}</strong><small>${escapeHtml(employee.zone)} · ${shiftLabels[employee.shift]}</small></span><span class="compact-meta"><b>${jobs ? "في مهمة" : "متاح"}</b><small>${formatCount(jobs, "حجز نشط", "حجوزات نشطة", "active job", "active jobs")}</small></span></div>`;
    }).join("") : '<div class="empty-box">لا يوجد مختصون نشطون</div>';
  }

  function bookingMatchesFilters(booking) {
    const query = document.getElementById("bookingSearch")?.value.trim().toLowerCase() || "";
    const status = document.getElementById("bookingStatusFilter")?.value || "all";
    const date = document.getElementById("bookingDateFilter")?.value || "";
    const haystack = `${booking.id} ${booking.customer} ${booking.phone} ${booking.plate} ${booking.serviceName} ${booking.vehicle} ${employeeName(booking.employeeId, booking.employeeName)}`.toLowerCase();
    return (!query || haystack.includes(query)) && (status === "all" || booking.status === status) && (!date || booking.date === date);
  }

  function renderBookings() {
    const body = document.getElementById("bookingsTableBody");
    const visible = bookings.filter(bookingMatchesFilters).sort((a, b) => `${b.date}${b.time}`.localeCompare(`${a.date}${a.time}`));
    document.getElementById("bookingsCount").textContent = formatCount(visible.length, "حجز", "حجوزات", "booking", "bookings");
    if (!visible.length) {
      body.innerHTML = '<tr><td colspan="10"><div class="empty-box">لا توجد حجوزات مطابقة</div></td></tr>';
      return;
    }
    body.innerHTML = visible.map(booking => {
      const cancelled = booking.status === "cancelled";
      return `<tr data-booking-id="${escapeHtml(booking.id)}">
        <td data-label="رقم الحجز"><span class="booking-id">${escapeHtml(formatDigits(booking.id))}</span></td>
        <td data-label="العميل"><span class="cell-main">${escapeHtml(booking.customer)}</span><span class="cell-sub">${escapeHtml(formatDigits(booking.phone))}<br>${escapeHtml(formatDigits(booking.plate))}</span></td>
        <td data-label="الخدمة والسيارة"><span class="cell-main">${escapeHtml(booking.serviceName)}</span><span class="cell-sub">${escapeHtml(booking.vehicle)}</span></td>
        <td data-label="الموعد"><span class="cell-main">${formatDate(booking.date)}</span><span class="cell-sub">${escapeHtml(formatDigits(booking.time))}</span></td>
        <td data-label="الموظف"><span class="cell-main">${escapeHtml(employeeName(booking.employeeId, booking.employeeName))}</span></td>
        <td data-label="الإجمالي"><span class="cell-main">${formatMoney(booking.total)}</span></td>
        <td data-label="طريقة الدفع">${escapeHtml(paymentLabels[booking.payment] || "غير محدد")}</td>
        <td data-label="الدفع">${escapeHtml(paymentStatusLabels[booking.paymentStatus] || paymentStatusLabels.unknown)}</td>
        <td data-label="حالة الحجز"><span class="status-pill status-${booking.status}">${statusLabels[booking.status] || "محجوز"}</span></td>
        <td data-label="الإجراءات"><div class="row-actions">
          <button class="row-action primary" type="button" data-booking-action="invoice">حفظ PDF</button>
          <button class="row-action" type="button" data-booking-action="edit">تعديل</button>
          ${cancelled
            ? '<button class="row-action" type="button" data-booking-action="restore">استعادة</button><button class="row-action danger" type="button" data-booking-action="delete">حذف</button>'
            : '<button class="row-action danger" type="button" data-booking-action="cancel">إلغاء</button>'}
        </div></td>
      </tr>`;
    }).join("");
  }

  function renderEmployees() {
    const query = document.getElementById("employeeSearch")?.value.trim().toLowerCase() || "";
    const state = document.getElementById("employeeStateFilter")?.value || "all";
    const visible = employees.filter(employee => {
      const haystack = `${employee.id} ${employee.name} ${employee.phone} ${employee.zone} ${roleLabels[employee.role]}`.toLowerCase();
      return (!query || haystack.includes(query)) && (state === "all" || (state === "active" ? employee.active : !employee.active));
    });
    const grid = document.getElementById("employeeGrid");
    grid.innerHTML = visible.length ? visible.map(employee => {
      const completed = completedJobs(employee.id);
      return `<article class="employee-card" data-employee-id="${escapeHtml(employee.id)}">
        <div class="employee-card-head"><span class="employee-avatar">${escapeHtml(employee.name.charAt(0))}</span><div><strong>${escapeHtml(employee.name)}</strong><small>${escapeHtml(formatDigits(employee.id))} · ${roleLabels[employee.role]}</small></div></div>
        <div class="employee-info"><span>الهاتف<b>${escapeHtml(formatDigits(employee.phone))}</b></span><span>المنطقة<b>${escapeHtml(employee.zone)}</b></span><span>الوردية<b>${shiftLabels[employee.shift]}</b></span><span>الإنجاز<b>${formatCount(completed.length, "حجز", "حجوزات", "booking", "bookings")}</b></span></div>
        <div class="employee-card-foot"><span class="employee-state ${employee.active ? "active" : "inactive"}">${employee.active ? "نشط" : "موقوف"}</span><div class="employee-card-actions"><button class="row-action" type="button" data-employee-action="edit">تعديل</button><button class="row-action ${employee.active ? "danger" : "primary"}" type="button" data-employee-action="toggle">${employee.active ? "إيقاف" : "تفعيل"}</button>${employee.active ? "" : '<button class="row-action danger" type="button" data-employee-action="delete">حذف الموظف</button>'}</div></div>
      </article>`;
    }).join("") : '<div class="empty-box">لا توجد نتائج مطابقة</div>';

    const active = employees.filter(employee => employee.active);
    const busy = active.filter(employee => activeJobs(employee.id) > 0);
    const ranking = employees.map(employee => ({ name: employee.name, count: completedJobs(employee.id).length })).sort((a, b) => b.count - a.count);
    document.getElementById("employeeTotal").textContent = formatDigits(employees.length);
    document.getElementById("employeeActive").textContent = formatDigits(active.length);
    document.getElementById("employeeBusy").textContent = formatDigits(busy.length);
    document.getElementById("employeeTop").textContent = ranking[0]?.count ? ranking[0].name : "—";
  }

  function removeInactiveEmployee(id) {
    const employee = employeeById(id);
    if (!employee || employee.active) return;
    if (bookings.some(booking => booking.employeeId === id && booking.status === "booked" && booking.date >= localDate())) {
      showToast(settings.language === "en" ? "Reassign this employee's upcoming bookings before deletion." : "أعد تعيين حجوزات الموظف القادمة قبل حذفه.");
      return;
    }
    bookings.forEach(booking => { if (booking.employeeId === id && !booking.employeeName) booking.employeeName = employee.name; });
    deletedEmployeeIds.add(id);
    employees = employees.filter(item => item.id !== id);
    localStorage.setItem(DELETED_EMPLOYEES_KEY, JSON.stringify([...deletedEmployeeIds]));
    writeStore(STORAGE.employees, employees);
    writeStore(STORAGE.bookings, bookings);
    renderAll();
    showToast(settings.language === "en" ? "Employee removed; previous bookings were kept." : "تم حذف الموظف مع الاحتفاظ بحجوزاته السابقة.");
  }

  function getReportBookings() {
    const from = document.getElementById("reportFrom")?.value || localDate(-30);
    const to = document.getElementById("reportTo")?.value || localDate();
    return bookings.filter(booking => booking.date >= from && booking.date <= to);
  }

  function renderReports() {
    const source = getReportBookings();
    const paid = source.filter(isPaidBooking);
    const cancelled = source.filter(booking => booking.status === "cancelled");
    const from = document.getElementById("reportFrom")?.value || localDate(-30), to = document.getElementById("reportTo")?.value || localDate();
    const periodExpenses = expenses.filter(item => !deletedExpenseIds.has(item.id) && item.date >= from && item.date <= to);
    const revenue = paid.reduce((sum, booking) => sum + Number(booking.total || 0), 0);
    const expenseTotal = periodExpenses.reduce((sum, item) => sum + Number(item.amount || 0), 0);
    document.getElementById("reportExpenses").textContent = formatMoney(expenseTotal);
    document.getElementById("reportNet").textContent = formatMoney(revenue - expenseTotal);
    const offered = source.filter(booking => booking.status !== "cancelled" && Number(booking.pricingSnapshot?.discount) > 0);
    document.getElementById("reportDiscounts").textContent = formatMoney(offered.reduce((sum, booking) => sum + Number(booking.pricingSnapshot.discount), 0));
    document.getElementById("reportOfferCount").textContent = formatCount(offered.length, "حجز بعرض", "حجوزات بعرض", "booking with offer", "bookings with offers");
    const completion = source.length ? Math.round((paid.length / source.length) * 100) : 0;
    document.getElementById("reportBookings").textContent = formatDigits(source.length);
    document.getElementById("reportRevenue").textContent = formatMoney(revenue);
    document.getElementById("reportCompletion").textContent = `${formatDigits(completion)}%`;
    document.getElementById("reportCancelled").textContent = formatDigits(cancelled.length);

    const byService = new Map();
    source.forEach(booking => {
      const label = booking.serviceName || serviceById(booking.serviceId)?.name || "خدمة سابقة";
      byService.set(label, (byService.get(label) || 0) + 1);
    });
    renderBars("serviceReport", [...byService].map(([name, count]) => ({ name, count })));

    const byVehicle = new Map();
    source.forEach(booking => {
      const name = booking.vehicle || "غير محدد";
      byVehicle.set(name, (byVehicle.get(name) || 0) + 1);
    });
    renderBars("vehicleReport", [...byVehicle].map(([name, count]) => ({ name, count })));

    const byPayment = new Map();
    paid.forEach(booking => {
      const name = paymentLabels[booking.payment] || "غير محدد";
      const item = byPayment.get(name) || { count: 0, revenue: 0 };
      item.count += 1; item.revenue += Number(booking.total || 0); byPayment.set(name, item);
    });
    document.getElementById("paymentReport").innerHTML = [...byPayment].map(([name, item]) => `<div class="performance-row"><span class="team-avatar">${settings.language === "en" ? "EGP" : "ج"}</span><span><strong>${escapeHtml(name)}</strong><small>${formatCount(item.count, "حجز مدفوع", "حجوزات مدفوعة", "paid booking", "paid bookings")}</small></span><b>${formatMoney(item.revenue)}</b></div>`).join("") || '<div class="empty-box">لا توجد مدفوعات خلال الفترة</div>';

    const staff = new Map(employees.map(employee => [employee.id, employee.name]));
    paid.forEach(booking => { if (booking.employeeId && !staff.has(booking.employeeId)) staff.set(booking.employeeId, booking.employeeName || "موظف سابق"); });
    const performance = [...staff].map(([id, name]) => {
      const jobs = paid.filter(booking => booking.employeeId === id);
      return { employee: { id, name }, count: jobs.length, revenue: jobs.reduce((sum, booking) => sum + Number(booking.total || 0), 0) };
    }).sort((a, b) => b.count - a.count);
    document.getElementById("employeeReport").innerHTML = performance.map(item => `<div class="performance-row"><span class="team-avatar">${escapeHtml(formatDigits(item.employee.name.charAt(0)))}</span><span><strong>${escapeHtml(formatDigits(item.employee.name))}</strong><small>${formatCount(item.count, "حجز مدفوع", "حجوزات مدفوعة", "paid booking", "paid bookings")}</small></span><b>${formatMoney(item.revenue)}</b></div>`).join("");
  }

  function renderBars(elementId, entries) {
    const target = document.getElementById(elementId);
    if (!target) return;
    const max = Math.max(1, ...entries.map(item => item.count));
    target.innerHTML = entries.length ? entries.map(item => `<div class="bar-row"><span>${escapeHtml(item.name)}</span><div class="bar-track"><div class="bar-fill" style="width:${(item.count / max) * 100}%"></div></div><b>${formatDigits(item.count)}</b></div>`).join("") : '<div class="empty-box">لا توجد بيانات خلال الفترة</div>';
  }

  function populateBookingOptions() {
    const serviceSelect = document.getElementById("serviceType");
    const employeeSelect = document.getElementById("assignedEmployee");
    const currentService = serviceSelect.value;
    const currentEmployee = employeeSelect.value;
    serviceSelect.innerHTML = services.map(service => `<option value="${service.id}">${escapeHtml(service.name)}</option>`).join("");
    const vehicleSelect = document.getElementById("vehicleType");
    const currentVehicle = categoryIdFor(vehicleSelect.value);
    vehicleSelect.innerHTML = categories.map(category => `<option value="${escapeHtml(category.id)}">${escapeHtml(category.name)}</option>`).join("");
    employeeSelect.innerHTML = '<option value="">غير معيّن</option>' + employees.filter(employee => employee.active && employee.role === "washer").map(employee => `<option value="${escapeHtml(employee.id)}">${escapeHtml(employee.name)} · ${escapeHtml(employee.zone)}</option>`).join("");
    if (services.some(service => service.id === currentService)) serviceSelect.value = currentService;
    if ([...vehicleSelect.options].some(option => option.value === currentVehicle)) vehicleSelect.value = currentVehicle;
    if ([...employeeSelect.options].some(option => option.value === currentEmployee)) employeeSelect.value = currentEmployee;
  }

  function calculateBookingTotal() {
    const existing = bookingById(document.getElementById("bookingId").value);
    if (existing) {
      document.getElementById("bookingTotal").value = Number(existing.total) || 0;
      return;
    }
    const price = bookingPrice(document.getElementById("serviceType").value, document.getElementById("vehicleType").value, document.getElementById("bookingDate").value);
    document.getElementById("bookingTotal").value = price.total === null ? "" : price.total;
    const hint = document.getElementById("bookingOfferHint");
    hint.hidden = !price.discount;
    hint.textContent = price.discount ? `${price.offerName} · ${settings.language === "en" ? "Savings" : "قيمة الخصم"} ${formatMoney(price.discount)}` : "";
  }

  function timeMinutes(value) {
    const [hours, minutes] = String(value || "0:0").split(":").map(Number);
    return hours * 60 + minutes;
  }

  function bookingMinutes(booking) { return Number(booking.durationMinutes) || 60; }

  function renderSchedule() {
    const grid = document.getElementById("scheduleGrid");
    if (!grid) return;
    const dateInput = document.getElementById("scheduleDate");
    if (dateInput && !dateInput.value) dateInput.value = localDate();
    const date = dateInput?.value || localDate();
    const dayBookings = bookings.filter(item => item.date === date && item.status === "booked");
    const workers = employees.filter(employee => employee.active && employee.role === "washer");
    const capacity = workers.length ? workers : [null];
    const slots = [];
    for (let minute = 8 * 60; minute <= 20 * 60; minute += 30) {
      const time = `${String(Math.floor(minute / 60)).padStart(2, "0")}:${String(minute % 60).padStart(2, "0")}`;
      const overlaps = dayBookings.filter(booking => timeMinutes(booking.time) < minute + 30 && timeMinutes(booking.time) + bookingMinutes(booking) > minute);
      const busyIds = new Set(overlaps.filter(booking => booking.employeeId && workers.some(worker => worker.id === booking.employeeId)).map(booking => booking.employeeId));
      const busy = Math.min(capacity.length, workers.length ? busyIds.size + overlaps.filter(booking => !booking.employeeId).length : (overlaps.length ? 1 : 0));
      const available = Math.max(0, capacity.length - busy);
      const startingHere = dayBookings.filter(booking => booking.time === time);
      slots.push(`<article class="schedule-slot ${available === 0 ? "full" : ""}"><div class="schedule-slot-head"><strong>${formatDigits(time)}</strong><span>${available ? `${formatDigits(available)} ${settings.language === "en" ? "available" : "متاح"}` : (settings.language === "en" ? "Full" : "ممتلئ")}</span></div>${startingHere.map(booking => `<div class="schedule-appointment"><strong>${escapeHtml(formatDigits(booking.customer))}</strong><span>${escapeHtml(formatDigits(booking.serviceName))} · ${escapeHtml(formatDigits(employeeName(booking.employeeId, booking.employeeName)))}</span></div>`).join("")}${available ? `<button class="schedule-add" type="button" data-schedule-time="${time}">${settings.language === "en" ? "+ Add booking" : "+ حجز في الموعد"}</button>` : ""}</article>`);
    }
    const totalAvailable = slots.reduce((sum, html) => sum + (html.includes("data-schedule-time") ? 1 : 0), 0);
    document.getElementById("scheduleSummary").textContent = settings.language === "en"
      ? `${formatDigits(dayBookings.length)} bookings on this day · ${formatDigits(totalAvailable)} available half-hour slots · ${formatDigits(workers.length)} active wash specialists`
      : `${formatDigits(dayBookings.length)} حجوزات في هذا اليوم · ${formatDigits(totalAvailable)} فترة نصف ساعة متاحة · ${formatDigits(workers.length)} مختصين نشطين`;
    grid.innerHTML = slots.join("");
  }

  function renderExpenses() {
    const body = document.getElementById("expensesTableBody");
    if (!body) return;
    const visible = expenses.filter(item => !deletedExpenseIds.has(item.id)).sort((a, b) => `${b.date}${b.id}`.localeCompare(`${a.date}${a.id}`));
    body.innerHTML = visible.length ? visible.map(item => `<tr><td>${formatDate(item.date)}</td><td>${escapeHtml(formatDigits(item.description))}</td><td>${formatMoney(item.amount)}</td><td><button class="row-action expense-delete" type="button" data-expense-delete="${escapeHtml(item.id)}">${settings.language === "en" ? "Delete" : "حذف"}</button></td></tr>`).join("") : `<tr><td colspan="4"><div class="empty-box">${settings.language === "en" ? "No expenses recorded" : "لا توجد مصروفات مسجلة"}</div></td></tr>`;
    document.getElementById("expensesCount").textContent = formatCount(visible.length, "مصروف", "مصروفات", "expense", "expenses");
    document.getElementById("expensesTotal").textContent = formatMoney(visible.reduce((sum, item) => sum + Number(item.amount || 0), 0));
  }

  function saveExpenses() {
    expenses = expenses.filter(item => !deletedExpenseIds.has(item.id));
    localStorage.setItem(STORAGE.expenses, JSON.stringify(expenses));
    localStorage.setItem(DELETED_EXPENSES_KEY, JSON.stringify([...deletedExpenseIds]));
    scheduleRemoteSync();
  }

  function renderPricing() {
    const head = document.getElementById("pricingTableHead");
    const body = document.getElementById("pricingTableBody");
    if (!head || !body) return;
    head.innerHTML = `<tr><th>الخدمة</th>${categories.map(category => `<th><input aria-label="اسم فئة السيارة" data-category-name="${escapeHtml(category.id)}" value="${escapeHtml(category.name)}"><button class="row-action danger" type="button" data-remove-category="${escapeHtml(category.id)}">حذف</button></th>`).join("")}<th>إدارة</th></tr>`;
    body.innerHTML = services.map(service => `<tr><td><input aria-label="اسم الخدمة" data-service-name="${escapeHtml(service.id)}" value="${escapeHtml(service.name)}"></td>${categories.map(category => {
      const price = configuredPrice(service.id, category.id);
      const priceLabel = settings.language === "en" ? `Price ${translations[service.name] || service.name} - ${translations[category.name] || category.name}` : `سعر ${service.name} - ${category.name}`;
      return `<td><input type="number" min="0" step="0.01" inputmode="decimal" aria-label="${escapeHtml(priceLabel)}" data-price-service="${escapeHtml(service.id)}" data-price-category="${escapeHtml(category.id)}" value="${price === null ? "" : price}" placeholder="—"></td>`;
    }).join("")}<td><button class="row-action danger" type="button" data-remove-service="${escapeHtml(service.id)}">حذف</button></td></tr>`).join("");
  }

  let editingOfferId = "";
  function renderOffers() {
    const list = document.getElementById("offerList");
    list.innerHTML = (pricing.offers || []).map(offer => {
      const status = !offer.enabled ? (settings.language === "en" ? "Disabled" : "متوقف") :
        localDate() < offer.start ? (settings.language === "en" ? "Upcoming" : "قادم") :
        localDate() > offer.end ? (settings.language === "en" ? "Ended" : "منتهي") : (settings.language === "en" ? "Active" : "ساري");
      return `<article class="panel-card offer-settings"><strong>${escapeHtml(offer.name)}</strong><p>${escapeHtml(status)} · ${escapeHtml(offer.start || "—")} — ${escapeHtml(offer.end || "—")}</p><div class="row-actions"><button type="button" class="row-action" data-edit-offer="${escapeHtml(offer.id)}">${settings.language === "en" ? "Edit" : "تعديل"}</button><button type="button" class="row-action" data-toggle-offer="${escapeHtml(offer.id)}">${offer.enabled ? (settings.language === "en" ? "Disable" : "إيقاف") : (settings.language === "en" ? "Enable" : "تفعيل")}</button></div></article>`;
    }).join("") || (settings.language === "en" ? "No offers" : "لا توجد عروض");
  }
  function editOffer(id = "") {
    const offer = (pricing.offers || []).find(item => item.id === id);
    editingOfferId = offer?.id || "";
    document.getElementById("offerEditor").hidden = false;
    document.getElementById("offerName").value = offer?.name || "";
    document.getElementById("offerStart").value = offer?.start || localDate();
    document.getElementById("offerEnd").value = offer?.end || localDate(6);
    document.getElementById("offerDays").value = Math.round((Date.parse(document.getElementById("offerEnd").value) - Date.parse(document.getElementById("offerStart").value)) / 86400000) + 1;
    document.getElementById("offerEnabled").checked = offer?.enabled || false;
    document.getElementById("offerPriceHead").innerHTML = `<tr><th>${settings.language === "en" ? "Service" : "الخدمة"}</th>${categories.map(c => `<th>${escapeHtml(c.name)}</th>`).join("")}</tr>`;
    document.getElementById("offerPriceBody").innerHTML = services.map(s => `<tr><td>${escapeHtml(s.name)}</td>${categories.map(c => `<td><input type="number" min="0" step="0.01" data-offer-price="${escapeHtml(s.id)}" data-category="${escapeHtml(c.id)}" value="${offer?.prices?.[s.id]?.[c.id] ?? ""}" placeholder="—"></td>`).join("")}</tr>`).join("");
  }

  function normalizedId(value) {
    return value.trim().toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || `item-${Date.now()}`;
  }

  function updateBookingTotalLock(existing) {
    const total = document.getElementById("bookingTotal");
    total.readOnly = Boolean(existing);
    total.title = existing ? "سعر الحجز محفوظ كما سُجل أول مرة" : "يُحسب السعر من الإعدادات";
  }

  function openModal(id) {
    document.getElementById(id).hidden = false;
    document.body.style.overflow = "hidden";
  }

  function closeModal(id) {
    document.getElementById(id).hidden = true;
    if (!["bookingModal", "employeeModal", "confirmModal"].some(modalId => !document.getElementById(modalId).hidden)) document.body.style.overflow = "";
  }

  function openBookingForm(id = "", defaults = {}) {
    populateBookingOptions();
    const booking = id ? bookingById(id) : null;
    document.getElementById("bookingModalTitle").textContent = booking ? "تعديل الحجز" : "إضافة حجز جديد";
    document.getElementById("bookingId").value = booking?.id || "";
    document.getElementById("customerName").value = booking?.customer || "";
    document.getElementById("customerPhone").value = booking?.phone || "";
    document.getElementById("vehiclePlate").value = booking?.plate || "";
    document.getElementById("vehicleType").value = categoryIdFor(booking?.vehicle) || categories[0]?.id || "";
    document.getElementById("serviceType").value = services.some(item => item.id === booking?.serviceId) ? booking.serviceId : (services[0]?.id || "");
    document.getElementById("bookingDate").value = booking?.date || defaults.date || localDate();
    document.getElementById("bookingTime").value = booking?.time || defaults.time || new Date().toTimeString().slice(0, 5);
    document.getElementById("assignedEmployee").value = booking?.employeeId || "";
    document.getElementById("paymentMethod").value = booking?.payment || settings.payment || "cash";
    document.getElementById("defaultPayment").value = settings.payment || "cash";
    document.getElementById("bookingNotes").value = booking?.notes || "";
    updateBookingTotalLock(booking);
    if (booking) {
      document.getElementById("bookingTotal").value = Number(booking.total) || 0;
      const hint = document.getElementById("bookingOfferHint"), snapshot = booking.pricingSnapshot;
      hint.hidden = !snapshot?.discount;
      hint.textContent = snapshot?.discount ? `${snapshot.offerName} · ${settings.language === "en" ? "Savings" : "قيمة الخصم"} ${formatMoney(snapshot.discount)}` : "";
    }
    else calculateBookingTotal();
    openModal("bookingModal");
    setTimeout(() => document.getElementById("customerName").focus(), 80);
  }

  function openEmployeeForm(id = "") {
    const employee = id ? employeeById(id) : null;
    document.getElementById("employeeModalTitle").textContent = employee ? "تعديل بيانات الموظف" : "إضافة موظف";
    document.getElementById("editEmployeeId").value = employee?.id || "";
    document.getElementById("employeeName").value = employee?.name || "";
    document.getElementById("employeePhone").value = employee?.phone || "";
    document.getElementById("employeeRole").value = employee?.role || "washer";
    document.getElementById("employeeZone").value = employee?.zone || "";
    document.getElementById("employeeShift").value = employee?.shift || "morning";
    document.getElementById("employeeEnabled").checked = employee?.active ?? true;
    openModal("employeeModal");
    setTimeout(() => document.getElementById("employeeName").focus(), 80);
  }

  function confirmAction(title, message, buttonLabel, callback) {
    document.getElementById("confirmTitle").textContent = localizedText(title);
    document.getElementById("confirmMessage").textContent = localizedText(message);
    document.getElementById("confirmYes").textContent = localizedText(buttonLabel);
    confirmCallback = callback;
    openModal("confirmModal");
  }

  function updateBookingStatus(id, status) {
    const booking = bookingById(id);
    if (!booking) return;
    booking.status = status;
    booking.updatedAt = new Date().toISOString();
    writeStore(STORAGE.bookings, bookings);
    renderAll();
    showToast(settings.language === "en" ? `Booking ${id} updated to ${localizedText(statusLabels[status], "en")}` : `تم تحديث الحجز ${id} إلى ${statusLabels[status]}`);
  }

  function deleteCancelledBooking(id) {
    const booking = bookingById(id);
    if (!booking || booking.status !== "cancelled") return;
    deletedBookingIds.add(id);
    localStorage.setItem(DELETED_BOOKINGS_KEY, JSON.stringify([...deletedBookingIds]));
    bookings = bookings.filter(item => item.id !== id);
    writeStore(STORAGE.bookings, bookings);
    renderAll();
    showToast(settings.language === "en" ? `Booking ${id} deleted` : `تم حذف الحجز ${id}`);
  }

  function nextBookingId() {
    return `AY-${Date.now().toString().slice(-6)}`;
  }

  function reportData() {
    const source = getReportBookings(), paid = source.filter(isPaidBooking);
    const revenue = paid.reduce((sum, b) => sum + Number(b.total || 0), 0);
    const from = document.getElementById("reportFrom")?.value || localDate(-30), to = document.getElementById("reportTo")?.value || localDate();
    const periodExpenses = expenses.filter(item => !deletedExpenseIds.has(item.id) && item.date >= from && item.date <= to);
    const expenseTotal = periodExpenses.reduce((sum, item) => sum + Number(item.amount || 0), 0);
    const cancelled = source.filter(b => b.status === "cancelled");
    const offered = source.filter(b => b.status !== "cancelled" && Number(b.pricingSnapshot?.discount) > 0);
    const discounts = offered.reduce((sum, b) => sum + Number(b.pricingSnapshot.discount), 0);
    const group = (items, label, amount) => {
      const map = new Map();
      items.forEach(b => {
        const name = label(b), row = map.get(name) || { name, count: 0, amount: 0 };
        row.count++; row.amount += amount ? amount(b) : 0; map.set(name, row);
      });
      return [...map.values()];
    };
    return {
      source, paid, revenue, cancelled, offered, discounts, expenses: periodExpenses, expenseTotal, net: revenue - expenseTotal,
      payments: group(paid, b => paymentLabels[b.payment] || "غير محدد", b => Number(b.total || 0)),
      services: group(source, b => b.serviceName || "خدمة سابقة"),
      vehicles: group(source, b => b.vehicle || "غير محدد"),
      employees: [...new Map([...employees.map(employee => [employee.id, employee.name]), ...paid.filter(booking => booking.employeeId && !employees.some(employee => employee.id === booking.employeeId)).map(booking => [booking.employeeId, booking.employeeName || "موظف سابق"])]).entries()].map(([id, name]) => {
        const jobs = paid.filter(booking => booking.employeeId === id);
        return { name, count: jobs.length, amount: jobs.reduce((n,b) => n + Number(b.total || 0), 0) };
      }).sort((a,b) => b.count - a.count)
    };
  }
  function xmlEscape(v) { return String(v ?? "").replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;").replaceAll('"',"&quot;").replaceAll("'","&apos;"); }
  function concatBytes(parts) {
    const out = new Uint8Array(parts.reduce((n,p) => n+p.length,0)); let at=0;
    parts.forEach(p => { out.set(p,at); at += p.length; }); return out;
  }
  function zipStored(files) {
    const enc = new TextEncoder(), locals=[], centrals=[]; let offset=0;
    const crc32 = bytes => { let c=-1; for(const b of bytes){ c^=b; for(let i=0;i<8;i++) c=(c>>>1)^(c&1?0xEDB88320:0); } return (c^-1)>>>0; };
    files.forEach(([path,text]) => {
      const name=enc.encode(path), data=enc.encode(text), crc=crc32(data);
      const l=new Uint8Array(30+name.length), d=new DataView(l.buffer);
      d.setUint32(0,0x04034B50,true); d.setUint16(4,20,true); d.setUint16(6,0x0800,true); d.setUint16(8,0,true);
      d.setUint16(10,0,true); d.setUint16(12,0x21,true); d.setUint32(14,crc,true); d.setUint32(18,data.length,true);
      d.setUint32(22,data.length,true); d.setUint16(26,name.length,true); d.setUint16(28,0,true); l.set(name,30); locals.push(l,data);
      const c=new Uint8Array(46+name.length), v=new DataView(c.buffer);
      v.setUint32(0,0x02014B50,true); v.setUint16(4,20,true); v.setUint16(6,20,true); v.setUint16(8,0x0800,true);
      v.setUint16(10,0,true); v.setUint16(12,0,true); v.setUint16(14,0x21,true); v.setUint32(16,crc,true);
      v.setUint32(20,data.length,true); v.setUint32(24,data.length,true); v.setUint16(28,name.length,true);
      v.setUint16(30,0,true); v.setUint16(32,0,true); v.setUint16(34,0,true); v.setUint32(38,0,true);
      v.setUint32(42,offset,true); c.set(name,46); centrals.push(c); offset += l.length+data.length;
    });
    const central=concatBytes(centrals), end=new Uint8Array(22), e=new DataView(end.buffer);
    e.setUint32(0,0x06054B50,true); e.setUint16(4,0,true); e.setUint16(6,0,true); e.setUint16(8,files.length,true);
    e.setUint16(10,files.length,true); e.setUint32(12,central.length,true); e.setUint32(16,offset,true); e.setUint16(20,0,true);
    return concatBytes([...locals,central,end]);
  }
  function reportRows() {
    const d=reportData(), from=document.getElementById("reportFrom").value || localDate(-30), to=document.getElementById("reportTo").value || localDate();
    const english = settings.language === "en";
    const fromLabel = english ? new Date(from + "T12:00:00").toLocaleDateString("en-GB-u-nu-latn") : from;
    const toLabel = english ? new Date(to + "T12:00:00").toLocaleDateString("en-GB-u-nu-latn") : to;
    return { d, rows: english ? [
      [settings.name,"Bookings report","From " + fromLabel,"To " + toLabel],[],["Metric","Value"],
      ["Total bookings",d.source.length],["Paid revenue (EGP)",d.revenue],["Cancelled bookings",d.cancelled.length],
      ["Bookings with offers",d.offered.length],["Offer discounts (EGP)",d.discounts],
      ["Recorded payments",d.paid.length],["Expenses (EGP)",d.expenseTotal],["Net operating (EGP)",d.net],[],["Expenses","Date","Amount (EGP)"],...d.expenses.map(item=>[item.description,item.date,item.amount]),[],["Payment method","Paid bookings","Revenue (EGP)"],
      ...d.payments.map(x=>[translate(x.name),x.count,x.amount]),[],["Services","Bookings"],...d.services.map(x=>[translate(x.name),x.count]),
      [],["Vehicle categories","Bookings"],...d.vehicles.map(x=>[translate(x.name),x.count]),[],
      ["Employee performance","Paid bookings","Revenue (EGP)"],...d.employees.map(x=>[x.name,x.count,x.amount])
    ] : [
      [settings.name,"تقرير الحجوزات","من "+from,"إلى "+to],[],["المؤشر","القيمة"],
      ["إجمالي الحجوزات",d.source.length],["الإيرادات المدفوعة (ج.م)",d.revenue],["الحجوزات الملغاة",d.cancelled.length],
      ["حجوزات بعرض",d.offered.length],["خصومات العروض (ج.م)",d.discounts],
      ["عدد المدفوعات المسجلة",d.paid.length],["المصروفات (ج.م)",d.expenseTotal],["صافي التشغيل (ج.م)",d.net],[],["المصروفات","التاريخ","المبلغ (ج.م)"],...d.expenses.map(item=>[item.description,item.date,item.amount]),[],["طرق الدفع","عدد الحجوزات المدفوعة","الإيرادات (ج.م)"],
      ...d.payments.map(x=>[x.name,x.count,x.amount]),[],["الخدمات","عدد الحجوزات"],...d.services.map(x=>[x.name,x.count]),
      [],["فئات السيارات","عدد الحجوزات"],...d.vehicles.map(x=>[x.name,x.count]),[],
      ["أداء الموظفين","عدد الحجوزات المدفوعة","الإيرادات (ج.م)"],...d.employees.map(x=>[x.name,x.count,x.amount])
    ]};
  }
  function downloadBlob(blob,name) {
    const url=URL.createObjectURL(blob), a=document.createElement("a"); a.href=url; a.download=name;
    document.body.appendChild(a); a.click(); a.remove(); setTimeout(()=>URL.revokeObjectURL(url),60000);
  }
  function exportReportXlsx() {
    const result=reportRows(), rows=result.rows;
    const colName=n=>{let out="";while(n){const r=(n-1)%26;out=String.fromCharCode(65+r)+out;n=Math.floor((n-1)/26);}return out;};
    const sheetRows=rows.map((row,ri)=>"<row r=\""+(ri+1)+"\">"+row.map((val,ci)=>{
      const ref=colName(ci+1)+(ri+1);
      return typeof val==="number" ? "<c r=\""+ref+"\"><v>"+val+"</v></c>" : "<c r=\""+ref+"\" t=\"inlineStr\"><is><t xml:space=\"preserve\">"+xmlEscape(val)+"</t></is></c>";
    }).join("")+"</row>").join("");
    const sheet='<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView rightToLeft="'+(settings.language === "ar" ? "1" : "0")+'" workbookViewId="0"/></sheetViews><sheetData>'+sheetRows+'</sheetData></worksheet>';
    const files=[
      ["[Content_Types].xml",'<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>'],
      ["_rels/.rels",'<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>'],
      ["xl/workbook.xml",'<?xml version="1.0" encoding="UTF-8"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="'+(settings.language === "en" ? "Report" : "تقرير")+'" sheetId="1" r:id="rId1"/></sheets></workbook>'],
      ["xl/_rels/workbook.xml.rels",'<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>'],
      ["xl/worksheets/sheet1.xml",sheet]
    ];
    downloadBlob(new Blob([zipStored(files)],{type:"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"}),"allo-yellow-report-"+localDate()+".xlsx");
    showToast("تم تصدير ملف Excel");
  }
  function printableDocument(title, contents, shareText, actionsHtml = "") {
    const popup=window.open("","_blank");
    if(!popup){showToast("اسمح بالنوافذ المنبثقة لفتح المستند");return;}
    const english = settings.language === "en";
    const direction = english ? "ltr" : "rtl";
    const printActions = english
      ? '<div class="actions"><button onclick="window.print()">Print / save PDF</button><button id="shareButton" data-title="'+escapeHtml(title)+'" data-share="'+escapeHtml(shareText)+'">Share details</button></div>'
      : '<div class="actions"><button onclick="window.print()">طباعة / حفظ PDF</button><button id="shareButton" data-title="'+escapeHtml(title)+'" data-share="'+escapeHtml(shareText)+'">مشاركة التفاصيل</button></div>';
    popup.document.open();
    popup.document.write('<!doctype html><html lang="'+(english?"en":"ar")+'" dir="'+direction+'"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><title>'+escapeHtml(title)+'</title><style>'+
      '*{box-sizing:border-box}html{width:100%;min-width:320px;font-family:Montserrat,"Noto Sans Arabic",Tahoma,"Segoe UI",Arial,sans-serif}body{width:100%;min-width:320px;color:#222;margin:0;padding:24px;background:#fff;direction:'+direction+';-webkit-text-size-adjust:100%;font-size:16px}h1,h2{margin:0 0 16px;color:#222}h1{font-size:24px}.brand{display:flex;align-items:center;gap:12px;border-bottom:3px solid #d7df01;padding-bottom:14px;margin-bottom:20px}.brand img{width:80px;height:64px;object-fit:contain}.brand h1{margin:0}.brand-copy{flex:1}table{width:100%;border-collapse:collapse;margin:14px 0 22px;table-layout:fixed}th,td{border:1px solid #e5e5e5;padding:10px;text-align:'+ (english ? "left" : "right") + ';vertical-align:top;overflow-wrap:anywhere}th{background:#f5f5f5;width:36%}.actions{display:flex;flex-wrap:wrap;gap:10px;margin:0 auto 14px;max-width:780px}.actions button{min-height:44px;padding:11px 17px;border:0;border-radius:8px;background:#e6007e;color:#fff;font-weight:bold;cursor:pointer}.print-help{max-width:780px;margin:0 auto 18px;padding:12px;background:#fbfcdc;border-radius:8px;line-height:1.7}.paper{width:100%;max-width:780px;margin:auto}.amount{font-size:25px;font-weight:bold;color:#e6007e}.muted{color:#6b7280}@page{size:A4 portrait;margin:14mm}@media print{html,body{width:100%!important;min-width:0!important}body{padding:0;-webkit-print-color-adjust:exact;print-color-adjust:exact}.actions,.print-help{display:none}.paper{max-width:none}tr,.brand,.amount{break-inside:avoid;page-break-inside:avoid}}@media(max-width:600px){body{padding:12px}th,td{padding:8px 6px;font-size:15px}.brand{gap:9px;margin-bottom:16px}.brand img{width:68px;height:58px}.actions button{flex:1}}'+
      '</style></head><body>'+(actionsHtml || printActions)+'<main class="paper">'+contents+'</main><script>'+
      'document.getElementById("shareButton").addEventListener("click",async(event)=>{const b=event.currentTarget,text=b.dataset.share,title=b.dataset.title;try{if(navigator.share)await navigator.share({title,text});else if(navigator.clipboard){await navigator.clipboard.writeText(text);alert("'+(english?"Document details copied":"تم نسخ تفاصيل المستند")+'")}}catch(e){}});</scr'+'ipt></body></html>');
    popup.document.close();
    const mobileInvoice = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
    if (mobileInvoice) {
      const fitInvoiceToDevice = () => {
        const width = Math.max(320, Math.round(popup.screen.width || window.screen.width || popup.innerWidth));
        const viewport = popup.document.querySelector('meta[name="viewport"]');
        if (viewport) viewport.content = "width=" + width + ", initial-scale=1, viewport-fit=cover";
        popup.document.documentElement.style.width = width + "px";
        popup.document.body.style.width = width + "px";
      };
      fitInvoiceToDevice();
      popup.addEventListener("orientationchange", fitInvoiceToDevice);
    }
  }
  function renderInvoice(id, language) {
    const b = bookingById(id);
    if (!b) return;
    const english = language === "en";
    const number = "AY-INV-" + formatDigits(b.id);
    const labels = english
      ? ["Booking number", "Customer", "Phone", "License plate", "Vehicle category", "Service", "Appointment", "Payment method", "Payment status"]
      : ["رقم الحجز", "العميل", "الهاتف", "لوحة السيارة", "فئة السيارة", "الخدمة", "موعد الحجز", "طريقة الدفع", "حالة الدفع"];
    const translateValue = value => english ? (translations[value] || value) : value;
    const date = b.date ? new Date(`${b.date}T12:00:00`).toLocaleDateString(english ? "en-GB-u-nu-latn" : "ar-EG-u-nu-latn", { day: "numeric", month: "long", year: "numeric" }) : "—";
    const rows = [
      [labels[0], formatDigits(b.id)], [labels[1], formatDigits(b.customer)], [labels[2], formatDigits(b.phone)], [labels[3], formatDigits(b.plate)],
      [labels[4], translateValue(b.vehicle)], [labels[5], translateValue(b.pricingSnapshot?.serviceName || b.serviceName)],
      [labels[6], `${date} - ${formatDigits(b.time)}`], [labels[7], translateValue(paymentLabels[b.payment] || "غير محدد")],
      [labels[8], translateValue(paymentStatusLabels[b.paymentStatus] || paymentStatusLabels.unknown)]
    ];
    if (Number(b.pricingSnapshot?.discount) > 0) {
      const snapshot = b.pricingSnapshot, currency = english ? "EGP" : "ج.م";
      const amountText = value => new Intl.NumberFormat(english ? "en-EG-u-nu-latn" : "ar-EG-u-nu-latn", { maximumFractionDigits: 2 }).format(Number(value)) + " " + currency;
      rows.push([english ? "Base price" : "السعر الأساسي", amountText(snapshot.basePrice)],
        [english ? "Offer" : "العرض", snapshot.offerName],
        [english ? "Discount" : "الخصم", amountText(snapshot.discount)]);
    }
    const logoSrc = new URL("assets/alo-yellow-symbol.png", window.location.href).href;
    const amount = new Intl.NumberFormat(english ? "en-EG-u-nu-latn" : "ar-EG-u-nu-latn", { maximumFractionDigits: 2 }).format(Number(b.total) || 0);
    const contents = '<header class="brand"><img src="' + escapeHtml(logoSrc) + '" alt=""><div class="brand-copy"><h1>' + escapeHtml(settings.name) + '</h1><div>' + (english ? "Booking invoice" : "فاتورة حجز") + '</div></div></header><h2>' + (english ? "Invoice number " : "فاتورة رقم ") + escapeHtml(number) + '</h2><table><tbody>' +
      rows.map(row => '<tr><th>' + escapeHtml(row[0]) + '</th><td>' + escapeHtml(formatDigits(row[1] || "—")) + '</td></tr>').join("") +
      '</tbody></table><p class="amount">' + (english ? "Total: " + amount + " EGP" : "الإجمالي: " + amount + " ج.م") + '</p><p class="muted">' + (english ? "Booking status: " : "حالة الحجز: ") + escapeHtml(translateValue(statusLabels[b.status] || "محجوز")) + '</p>';
    const invoiceView = document.getElementById("invoiceView");
    invoiceView.setAttribute("dir", english ? "ltr" : "rtl");
    invoiceView.setAttribute("lang", language === "ar" ? "ar-EG-u-nu-latn" : "en-EG-u-nu-latn");
    if (/Android|iPhone|iPad|iPod/i.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1)) {
      const viewport = document.querySelector('meta[name="viewport"]');
      const deviceWidth = Math.max(320, Math.round(window.screen.width || window.innerWidth));
      if (viewport) viewport.content = "width=" + deviceWidth + ", initial-scale=1, viewport-fit=cover";
    }
    document.getElementById("invoicePaper").innerHTML = contents;
    const backButton = document.getElementById("invoiceBack");
    const printButton = document.getElementById("invoicePrint");
    const shareButton = document.getElementById("invoiceShare");
    document.getElementById("invoiceLanguageLabel").textContent = english ? "Invoice language" : "لغة الفاتورة";
    backButton.textContent = english ? "Back to system" : "العودة للنظام";
    printButton.textContent = english ? "Save or print PDF" : "حفظ أو طباعة PDF";
    shareButton.textContent = english ? "Share details" : "مشاركة التفاصيل";
    document.querySelector(".invoice-print-help").textContent = english
      ? "To save the invoice as PDF, choose Save as PDF or save it to your files after printing."
      : "لحفظ الفاتورة PDF: اضغط «حفظ أو طباعة PDF»، ثم اختر حفظ كـ PDF أو حفظ في الملفات.";
    shareButton.dataset.title = (english ? "Invoice " : "فاتورة ") + number;
    shareButton.dataset.share = english
      ? `${settings.name} - Invoice ${number}\nCustomer: ${b.customer}\nTotal: ${amount} EGP`
      : `${settings.name} - فاتورة ${number}\nالعميل: ${b.customer}\nالإجمالي: ${amount} ج.م`;
    document.title = "invoice-" + b.id;
  }

  function openInvoice(id) {
    const b = bookingById(id); if (!b) return;
    activeInvoiceId = id;
    document.getElementById("invoiceLanguage").value = settings.language;
    renderInvoice(id, settings.language);
    document.getElementById("invoiceView").hidden = false;
    document.getElementById("appShell").hidden = true;
    window.scrollTo(0, 0);
  }
  function exportReportPdf() {
    const result=reportRows(), d=result.d, from=document.getElementById("reportFrom").value, to=document.getElementById("reportTo").value;
    const rows=result.rows.map((row,i)=>"<tr>"+row.map(v=>i===0?"<th>"+escapeHtml(v)+"</th>":"<td>"+escapeHtml(v)+"</td>").join("")+"</tr>").join("");
    const logoSrc = new URL("assets/alo-yellow-symbol.png", window.location.href).href;
    const english = settings.language === "en";
    const fromLabel = english ? new Date(from + "T12:00:00").toLocaleDateString("en-GB-u-nu-latn") : from;
    const toLabel = english ? new Date(to + "T12:00:00").toLocaleDateString("en-GB-u-nu-latn") : to;
    const range = english ? "Bookings report from " + fromLabel + " to " + toLabel : "تقرير الحجوزات من " + fromLabel + " إلى " + toLabel;
    const contents='<header class="brand"><img src="'+escapeHtml(logoSrc)+'" alt=""><div class="brand-copy"><h1>'+escapeHtml(settings.name)+'</h1><div>'+escapeHtml(range)+'</div></div></header><table><tbody>'+rows+'</tbody></table>';
    const summary = english
      ? `${settings.name}: ${formatDigits(d.source.length)} bookings, revenue ${formatMoney(d.revenue)}, expenses ${formatMoney(d.expenseTotal)}, net ${formatMoney(d.net)}.`
      : `تقرير ${settings.name}: ${formatDigits(d.source.length)} حجز، الإيرادات ${formatMoney(d.revenue)}، المصروفات ${formatMoney(d.expenseTotal)}، صافي التشغيل ${formatMoney(d.net)}`;
    printableDocument(english ? settings.name + " report" : "تقرير " + settings.name, contents, summary);
  }

  function bindEvents() {
    window.addEventListener("orientationchange", () => {
      if (document.getElementById("invoiceView").hidden) return;
      const viewport = document.querySelector('meta[name="viewport"]');
      const deviceWidth = Math.max(320, Math.round(window.screen.width || window.innerWidth));
      if (viewport) viewport.content = "width=" + deviceWidth + ", initial-scale=1, viewport-fit=cover";
    });
    document.getElementById("invoiceBack").addEventListener("click", () => {
      document.getElementById("invoiceView").hidden = true;
      document.getElementById("appShell").hidden = false;
      activeInvoiceId = "";
      const viewport = document.querySelector('meta[name="viewport"]');
      if (viewport) viewport.content = "width=device-width, initial-scale=1, viewport-fit=cover";
      applySettings();
    });
    document.getElementById("invoiceLanguage").addEventListener("change", event => renderInvoice(activeInvoiceId, event.currentTarget.value));
    document.getElementById("invoicePrint").addEventListener("click", () => window.print());
    document.getElementById("invoiceShare").addEventListener("click", async event => {
      const button = event.currentTarget;
      const data = { title: button.dataset.title, text: button.dataset.share };
      try {
        if (navigator.share) await navigator.share(data);
        else if (navigator.clipboard) { await navigator.clipboard.writeText(data.text); showToast("تم نسخ تفاصيل الفاتورة"); }
      } catch {}
    });
    document.getElementById("darkModeToggle").addEventListener("change", event => {
      settings.darkMode = event.currentTarget.checked;
      localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
      applySettings();
      showToast(settings.darkMode ? "تم تفعيل الوضع الداكن على هذا الجهاز" : "تم إيقاف الوضع الداكن على هذا الجهاز");
    });
    document.getElementById("languageToggle").addEventListener("click", () => {
      settings.language = settings.language === "ar" ? "en" : "ar";
      localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
      updateClock(); applySettings(); renderAll(); switchView(activeView);
    });
    document.getElementById("settingsForm").addEventListener("submit", event => {
      event.preventDefault();
      settings.name = document.getElementById("systemName").value.trim() || defaultSettings.name;
      settings.primary = document.getElementById("primaryColor").value;
      settings.accent = document.getElementById("accentColor").value;
      settings.navy = document.getElementById("navyColor").value;
      settings.payment = document.getElementById("defaultPayment").value;
      localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings)); applySettings();
      showToast(settings.language === "ar" ? "تم حفظ إعدادات النظام" : "System settings saved");
    });
    document.getElementById("clearAllData").addEventListener("click", () => confirmAction(
      settings.language === "ar" ? "مسح كل بيانات النظام" : "Clear all system data",
      settings.language === "ar" ? "سيتم حذف كل الحجوزات والموظفين والخدمات والأسعار من المتصفح وقاعدة البيانات السحابية. لا يمكن التراجع عن هذا الإجراء." : "All bookings, employees, services, and prices will be deleted from this browser and cloud database. This cannot be undone.",
      settings.language === "ar" ? "مسح كل البيانات" : "Clear all data",
      async () => {
        bookings = []; employees = []; expenses = []; deletedExpenseIds = new Set(); deletedEmployeeIds = new Set(); localStorage.removeItem(DELETED_EMPLOYEES_KEY); localStorage.removeItem(DELETED_EXPENSES_KEY); pricing = { categories: [], services: [], prices: {} }; services = pricing.services; categories = pricing.categories;
        localStorage.setItem(CLEAR_PENDING_KEY, "1");
        localStorage.setItem(DATA_CLEARED_KEY, "1");
        localStorage.setItem(STORAGE.bookings, "[]"); localStorage.setItem(STORAGE.employees, "[]"); localStorage.setItem(DELETED_EMPLOYEES_KEY, "[]"); localStorage.setItem(STORAGE.expenses, "[]"); localStorage.setItem(DELETED_EXPENSES_KEY, "[]"); localStorage.setItem(STORAGE.pricing, JSON.stringify(pricing));
        clearTimeout(syncTimer);
        try { await pushRemoteState(); renderAll(); showToast(settings.language === "ar" ? "تم مسح كل البيانات" : "All data cleared"); }
        catch { scheduleRemoteSync(); showToast(settings.language === "ar" ? "تعذر تحديث قاعدة البيانات السحابية، ستتم إعادة المحاولة عند عودة الاتصال" : "Cloud update failed; it will retry when connected"); }
      }
    ));
    document.getElementById("loginForm").addEventListener("submit", async event => {
      event.preventDefault();
      const username = document.getElementById("loginUsername").value.trim().toLowerCase();
      const password = document.getElementById("loginPassword").value;
      const error = document.getElementById("loginError");
      error.textContent = "";
      try {
        const response = await fetch("/api/auth/login", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ username, password })
        });
        if (!response.ok) {
          error.textContent = response.status === 401 ? "اسم المستخدم أو كلمة المرور غير صحيحة." : "تعذر الاتصال بالخادم.";
          return;
        }
        const result = await response.json();
        setSession({ ...result.user, token: result.token });
        try { await loadRemoteState(true); }
        catch {
          setSession(null);
          error.textContent = "تم التحقق من الدخول، لكن قاعدة البيانات غير جاهزة. راجع إعدادات الخادم.";
          return;
        }
        activeView = "dashboard";
        applySession();
        renderAll();
      showToast(settings.language === "en" ? "Welcome " + result.user.name : "مرحباً " + result.user.name);
      } catch {
        error.textContent = "تعذر الاتصال بالخادم. افتح التطبيق من رابط الاستضافة.";
      } finally {
        document.getElementById("loginPassword").value = "";
      }
    });

    document.getElementById("logoutButton").addEventListener("click", () => {
      setSession(null);
      applySession();
    });

    document.querySelectorAll("[data-view]").forEach(button => button.addEventListener("click", () => switchView(button.dataset.view)));
    document.querySelectorAll("[data-go-view]").forEach(button => button.addEventListener("click", () => switchView(button.dataset.goView)));
    document.querySelectorAll("[data-open-booking]").forEach(button => button.addEventListener("click", () => openBookingForm()));
    document.getElementById("mobileMenu").addEventListener("click", () => document.getElementById("appShell").classList.toggle("menu-open"));
    document.addEventListener("click", event => {
      const shell = document.getElementById("appShell");
      if (window.matchMedia("(max-width: 900px)").matches && shell.classList.contains("menu-open") && !event.target.closest("#sidebar, #mobileMenu")) shell.classList.remove("menu-open");
    });

    document.querySelectorAll("[data-close-modal]").forEach(button => button.addEventListener("click", () => closeModal(button.dataset.closeModal)));
    document.querySelectorAll(".modal-backdrop").forEach(backdrop => backdrop.addEventListener("click", event => {
      if (event.target === backdrop && backdrop.id !== "confirmModal") closeModal(backdrop.id);
    }));
    document.addEventListener("keydown", event => {
      if (event.key !== "Escape") return;
      ["bookingModal", "employeeModal"].forEach(id => { if (!document.getElementById(id).hidden) closeModal(id); });
    });

    document.getElementById("serviceType").addEventListener("change", calculateBookingTotal);
    document.getElementById("scheduleDate").addEventListener("change", renderSchedule);
    document.getElementById("scheduleGrid").addEventListener("click", event => {
      const button = event.target.closest("[data-schedule-time]");
      if (button) openBookingForm("", { date: document.getElementById("scheduleDate").value || localDate(), time: button.dataset.scheduleTime });
    });
    document.getElementById("expenseForm").addEventListener("submit", event => {
      event.preventDefault();
      const description = document.getElementById("expenseDescription").value.trim();
      const amount = Number(document.getElementById("expenseAmount").value);
      const date = document.getElementById("expenseDate").value;
      if (!description || !Number.isFinite(amount) || amount <= 0 || !date) return;
      expenses.unshift({ id: "EXP-" + Date.now(), description, amount, date, createdAt: new Date().toISOString() });
      saveExpenses();
      event.currentTarget.reset();
      document.getElementById("expenseDate").value = localDate();
      renderExpenses(); renderReports();
      showToast("تم تسجيل المصروف");
    });
    document.getElementById("expensesTableBody").addEventListener("click", event => {
      const button = event.target.closest("[data-expense-delete]");
      if (!button) return;
      const id = button.dataset.expenseDelete;
      confirmAction(settings.language === "en" ? "Delete expense" : "حذف المصروف", settings.language === "en" ? "Delete this expense?" : "حذف هذا المصروف؟", settings.language === "en" ? "Delete" : "حذف", () => {
        deletedExpenseIds.add(id);
        expenses = expenses.filter(item => item.id !== id);
        saveExpenses(); renderExpenses(); renderReports();
        showToast("تم حذف المصروف");
      });
    });
    document.getElementById("pricingTableHead").addEventListener("change", event => {
      const input = event.target;
      if (!input.matches("[data-category-name]") || !input.value.trim()) return;
      const category = categoryById(input.dataset.categoryName);
      if (!category) return;
      category.name = input.value.trim();
      savePricing(); renderPricing(); populateBookingOptions();
    });
    document.getElementById("pricingTableHead").addEventListener("click", event => {
      const button = event.target.closest("[data-remove-category]");
      if (!button || categories.length < 2 || !window.confirm(translate("حذف فئة السيارة وأسعارها من الخيارات الجديدة؟ الحجوزات السابقة محفوظة."))) return;
      const id = button.dataset.removeCategory;
      pricing.categories = categories.filter(category => category.id !== id);
      categories = pricing.categories;
      Object.values(pricing.prices).forEach(prices => { delete prices[id]; });
      (pricing.offers || []).forEach(offer => Object.values(offer.prices || {}).forEach(prices => { delete prices[id]; }));
      savePricing(); renderPricing(); populateBookingOptions();
    });
    document.getElementById("pricingTableBody").addEventListener("change", event => {
      const input = event.target;
      if (input.matches("[data-price-service]")) {
        const serviceId = input.dataset.priceService, categoryId = input.dataset.priceCategory;
        const value = input.value.trim() === "" ? null : Number(input.value);
        if (value !== null && (!Number.isFinite(value) || value < 0)) return;
        pricing.prices[serviceId] ||= {};
        pricing.prices[serviceId][categoryId] = value;
      } else if (input.matches("[data-service-name]")) {
        const service = serviceById(input.dataset.serviceName);
        if (service && input.value.trim()) service.name = input.value.trim();
      }
      savePricing();
      renderPricing();
      populateBookingOptions();
      calculateBookingTotal();
      renderReports();
    });
    document.getElementById("newOffer").addEventListener("click", () => editOffer());
    document.getElementById("cancelOffer").addEventListener("click", () => { document.getElementById("offerEditor").hidden = true; });
    const offerField = id => document.getElementById(id);
    function updateOfferEnd() {
      const start = offerField("offerStart").value, days = Number(offerField("offerDays").value);
      if (!start || !Number.isInteger(days) || days < 1 || days > 366) return;
      const end = new Date(start + "T12:00:00Z");
      end.setUTCDate(end.getUTCDate() + days - 1);
      offerField("offerEnd").value = end.toISOString().slice(0, 10);
    }
    offerField("offerDays").addEventListener("change", updateOfferEnd);
    offerField("offerStart").addEventListener("change", updateOfferEnd);
    offerField("offerEnd").addEventListener("change", () => {
      const diff = (Date.parse(offerField("offerEnd").value) - Date.parse(offerField("offerStart").value)) / 86400000;
      if (Number.isFinite(diff)) offerField("offerDays").value = diff + 1;
    });
    offerField("offerList").addEventListener("click", event => {
      const edit = event.target.closest("[data-edit-offer]"), toggle = event.target.closest("[data-toggle-offer]");
      if (edit) editOffer(edit.dataset.editOffer);
      if (toggle) {
        const offer = (pricing.offers || []).find(item => item.id === toggle.dataset.toggleOffer);
        if (!offer) return;
        if (!offer.enabled && (!offer.start || !offer.end)) { editOffer(offer.id); return; }
        if (!offer.enabled) pricing.offers.forEach(item => { item.enabled = false; });
        offer.enabled = !offer.enabled;
        savePricing(); renderOffers();
      }
    });
    offerField("offerForm").addEventListener("submit", event => {
      event.preventDefault();
      const start = offerField("offerStart").value, end = offerField("offerEnd").value;
      if (end < start) { showToast(settings.language === "en" ? "End date must follow start date." : "تاريخ النهاية لازم يكون بعد البداية."); return; }
      const prices = {};
      for (const input of document.querySelectorAll("[data-offer-price]")) {
        if (input.value === "") continue;
        const base = configuredPrice(input.dataset.offerPrice, input.dataset.category), price = Number(input.value);
        if (base === null || !Number.isFinite(price) || price < 0 || price >= base) {
          showToast(settings.language === "en" ? "Offer price must be below base price." : "سعر العرض لازم يكون أقل من السعر الأساسي."); return;
        }
        (prices[input.dataset.offerPrice] ||= {})[input.dataset.category] = price;
      }
      pricing.offers ||= [];
      const enabled = offerField("offerEnabled").checked;
      if (enabled) pricing.offers.forEach(item => { item.enabled = false; });
      const record = { id: editingOfferId || "offer-" + Date.now(), name: offerField("offerName").value.trim(), start, end, enabled, prices, ...(editingOfferId === "year-end" ? { datesVersion: 1 } : {}) };
      if (!record.name) return;
      const index = pricing.offers.findIndex(item => item.id === record.id);
      if (index < 0) pricing.offers.push(record); else pricing.offers[index] = record;
      savePricing(); offerField("offerEditor").hidden = true; renderOffers();
      showToast(settings.language === "en" ? "Offer saved" : "تم حفظ العرض");
    });
    document.getElementById("pricingTableBody").addEventListener("click", event => {
      const button = event.target.closest("[data-remove-service]");
      if (!button) return;
      const id = button.dataset.removeService;
      if (services.length < 2 || !window.confirm(translate("حذف هذه الخدمة من قائمة الأسعار؟ الحجوزات السابقة محفوظة."))) return;
      pricing.services = services.filter(service => service.id !== id);
      delete pricing.prices[id];
      (pricing.offers || []).forEach(offer => { if (offer.prices) delete offer.prices[id]; });
      services = pricing.services;
      savePricing(); renderPricing(); populateBookingOptions(); renderReports();
    });
    document.getElementById("addServiceButton").addEventListener("click", () => {
      const name = window.prompt(translate("اسم الخدمة الجديدة:"));
      if (!name?.trim()) return;
      const id = normalizedId(name);
      if (services.some(service => service.id === id)) { showToast("هذه الخدمة موجودة بالفعل"); return; }
      pricing.services.push({ id, name: name.trim() });
      pricing.prices[id] = Object.fromEntries(categories.map(category => [category.id, null]));
      services = pricing.services; savePricing(); renderPricing(); populateBookingOptions();
    });
    document.getElementById("addVehicleButton").addEventListener("click", () => {
      const name = window.prompt(translate("اسم فئة السيارة:"));
      if (!name?.trim()) return;
      const id = normalizedId(name);
      if (categories.some(category => category.id === id)) { showToast("هذه الفئة موجودة بالفعل"); return; }
      pricing.categories.push({ id, name: name.trim() });
      services.forEach(service => { pricing.prices[service.id] ||= {}; pricing.prices[service.id][id] = null; });
      categories = pricing.categories; savePricing(); renderPricing(); populateBookingOptions();
    });
    document.getElementById("vehicleType").addEventListener("change", calculateBookingTotal);
    document.getElementById("bookingDate").addEventListener("change", () => {
      if (!document.getElementById("bookingId").value) calculateBookingTotal();
    });
    document.getElementById("bookingForm").addEventListener("submit", event => {
      event.preventDefault();
      const phone = normalizeCustomerPhone(document.getElementById("customerPhone").value);
      if (!phone) {
        showToast("اكتب رقمًا من 7 إلى 15 رقمًا، ويمكن إضافة مفتاح الدولة");
        document.getElementById("customerPhone").focus();
        return;
      }
      const existingId = document.getElementById("bookingId").value;
      const existing = existingId ? bookingById(existingId) : null;
      const service = serviceById(document.getElementById("serviceType").value);
      const categoryId = document.getElementById("vehicleType").value;
      const quote = bookingPrice(service.id, categoryId, document.getElementById("bookingDate").value);
      const unitPrice = quote.total;
      if (!existing && unitPrice === null) {
        showToast("لم يُحدد سعر هذه الخدمة لفئة السيارة المختارة");
        switchView("pricing");
        return;
      }
      const record = existing || { id: nextBookingId(), status: "booked", paymentStatus: "paid", createdAt: new Date().toISOString() };
      const originalTotal = Number(existing?.total);
      Object.assign(record, {
        customer: document.getElementById("customerName").value.trim(),
        phone,
        plate: document.getElementById("vehiclePlate").value.trim(),
        vehicle: categoryById(categoryId)?.name || categoryId,
        vehicleCategoryId: categoryId,
        serviceId: service.id,
        serviceName: service.name,
        date: document.getElementById("bookingDate").value,
        time: document.getElementById("bookingTime").value,
        employeeId: document.getElementById("assignedEmployee").value,
        employeeName: employeeById(document.getElementById("assignedEmployee").value)?.name || (existing?.employeeId === document.getElementById("assignedEmployee").value ? existing?.employeeName || "" : ""),
        durationMinutes: Number(existing?.durationMinutes) || 60,
        payment: document.getElementById("paymentMethod").value,
        total: existing ? (Number.isFinite(originalTotal) ? originalTotal : 0) : unitPrice,
        pricingSnapshot: existing?.pricingSnapshot || {
          serviceId: existing?.serviceId || service.id,
          serviceName: existing?.serviceName || service.name,
          vehicleCategoryId: existing?.vehicleCategoryId || categoryIdFor(existing?.vehicle) || categoryId,
          vehicleName: existing?.vehicle || categoryById(categoryId)?.name || categoryId,
          unitPrice: existing ? (Number.isFinite(originalTotal) ? originalTotal : 0) : unitPrice,
          ...(!existing ? { basePrice: quote.base, discount: quote.discount, offerName: quote.offerName } : {}),
          capturedAt: existing?.createdAt || new Date().toISOString()
        },
        notes: document.getElementById("bookingNotes").value.trim(),
        updatedAt: new Date().toISOString()
      });
      const employeeId = document.getElementById("assignedEmployee").value;
      const start = timeMinutes(record.time), end = start + bookingMinutes(record);
      const overlaps = bookings.filter(item => item.id !== record.id && item.status === "booked" && item.date === record.date && timeMinutes(item.time) < end && timeMinutes(item.time) + bookingMinutes(item) > start);
      if (employeeId && overlaps.some(item => !item.employeeId || item.employeeId === employeeId)) {
        showToast("هذا الموظف لديه حجز آخر في نفس الفترة."); return;
      }
      if (!employeeId) {
        const capacity = Math.max(1, employees.filter(employee => employee.active && employee.role === "washer").length);
        const occupied = new Set(overlaps.map(item => item.employeeId || `unassigned-${item.id}`)).size;
        if (occupied >= capacity) { showToast("لا توجد فترات متاحة"); return; }
      }
      if (!record.customer || !record.plate || !record.date || !record.time) {
        showToast("أكمل بيانات الحجز المطلوبة");
        return;
      }
      if (!existing) bookings.unshift(record);
      writeStore(STORAGE.bookings, bookings);
      closeModal("bookingModal");
      renderAll();
      switchView("bookings");
    showToast(settings.language === "en" ? (existing ? "Booking " + record.id + " updated" : "Booking " + record.id + " created") : (existing ? `تم تعديل الحجز ${record.id}` : `تم إنشاء الحجز ${record.id}`));
    });

    document.getElementById("bookingsTableBody").addEventListener("click", event => {
      const button = event.target.closest("[data-booking-action]");
      const row = event.target.closest("[data-booking-id]");
      if (!button || !row) return;
      const id = row.dataset.bookingId;
      const action = button.dataset.bookingAction;
      if (action === "edit") openBookingForm(id);
      if (action === "invoice") openInvoice(id);
      if (action === "cancel") confirmAction(
        settings.language === "en" ? "Cancel booking" : "إلغاء الحجز",
        settings.language === "en" ? `Booking ${id} will be cancelled and kept in reports.` : `سيتم إلغاء الحجز ${id} مع الاحتفاظ به في التقارير.`,
        settings.language === "en" ? "Cancel booking" : "إلغاء الحجز",
        () => updateBookingStatus(id, "cancelled")
      );
      if (action === "restore") updateBookingStatus(id, "booked");
      if (action === "delete") confirmAction(
        settings.language === "ar" ? "حذف الحجز الملغي" : "Delete cancelled booking",
        settings.language === "ar" ? `سيتم حذف الحجز ${id} نهائيًا من القائمة والتقارير.` : `Booking ${id} will be permanently removed from the list and reports.`,
        settings.language === "ar" ? "حذف الحجز" : "Delete booking",
        () => deleteCancelledBooking(id)
      );
    });

    ["bookingSearch", "bookingStatusFilter", "bookingDateFilter"].forEach(id => document.getElementById(id).addEventListener(id === "bookingSearch" ? "input" : "change", renderBookings));
    document.getElementById("clearBookingFilters").addEventListener("click", () => {
      document.getElementById("bookingSearch").value = "";
      document.getElementById("bookingStatusFilter").value = "all";
      document.getElementById("bookingDateFilter").value = "";
      renderBookings();
    });

    document.getElementById("addEmployeeButton").addEventListener("click", () => openEmployeeForm());
    document.getElementById("employeeForm").addEventListener("submit", event => {
      event.preventDefault();
      const phone = document.getElementById("employeePhone").value.replace(/\D/g, "");
      if (!/^01[0125]\d{8}$/.test(phone)) {
        showToast("اكتب رقم موبايل مصري صحيح للموظف");
        return;
      }
      const id = document.getElementById("editEmployeeId").value;
      const existing = id ? employeeById(id) : null;
      const record = existing || { id: `EMP-${Date.now().toString().slice(-6)}` };
      Object.assign(record, {
        name: document.getElementById("employeeName").value.trim(),
        phone,
        role: document.getElementById("employeeRole").value,
        zone: document.getElementById("employeeZone").value.trim(),
        shift: document.getElementById("employeeShift").value,
        active: document.getElementById("employeeEnabled").checked
      });
      if (!record.name || !record.zone) { showToast("أكمل اسم الموظف ومنطقة العمل"); return; }
      if (!existing) employees.unshift(record);
      writeStore(STORAGE.employees, employees);
      closeModal("employeeModal");
      renderAll();
      showToast(settings.language === "en" ? (existing ? "Employee updated" : "Employee added") : (existing ? "تم تحديث الموظف" : "تمت إضافة الموظف"));
    });

    document.getElementById("employeeGrid").addEventListener("click", event => {
      const button = event.target.closest("[data-employee-action]");
      const card = event.target.closest("[data-employee-id]");
      if (!button || !card) return;
      const employee = employeeById(card.dataset.employeeId);
      if (!employee) return;
      if (button.dataset.employeeAction === "edit") openEmployeeForm(employee.id);
      if (button.dataset.employeeAction === "delete" && !employee.active) confirmAction(
        settings.language === "en" ? "Remove employee" : "حذف الموظف",
        settings.language === "en" ? "Remove this inactive employee? Previous booking details will be kept." : "حذف الموظف بعد إيقافه؟ ستظل تفاصيل حجوزاته السابقة محفوظة.",
        settings.language === "en" ? "Remove employee" : "حذف الموظف",
        () => removeInactiveEmployee(employee.id)
      );
      if (button.dataset.employeeAction === "toggle") {
        const next = !employee.active;
        confirmAction(
          settings.language === "en" ? (next ? "Activate employee" : "Pause employee") : (next ? "تفعيل الموظف" : "إيقاف الموظف"),
          settings.language === "en" ? `${next ? "Activate" : "Pause"} ${employee.name}'s account for assignments?` : `${next ? "تفعيل" : "إيقاف"} حساب ${employee.name} للتعيين؟`,
          settings.language === "en" ? (next ? "Activate" : "Pause") : (next ? "تفعيل" : "إيقاف"),
          () => {
          employee.active = next;
          writeStore(STORAGE.employees, employees);
          renderAll();
          showToast(settings.language === "en" ? "Employee " + (next ? "activated" : "paused") : `تم ${next ? "تفعيل" : "إيقاف"} الموظف`);
        });
      }
    });
    document.getElementById("employeeSearch").addEventListener("input", renderEmployees);
    document.getElementById("employeeStateFilter").addEventListener("change", renderEmployees);

    document.getElementById("applyReport").addEventListener("click", renderReports);
    document.getElementById("exportReportXlsx").addEventListener("click", exportReportXlsx);
    document.getElementById("exportReportPdf").addEventListener("click", exportReportPdf);
    document.getElementById("confirmNo").addEventListener("click", () => { confirmCallback = null; closeModal("confirmModal"); });
    document.getElementById("confirmYes").addEventListener("click", () => {
      const callback = confirmCallback;
      confirmCallback = null;
      closeModal("confirmModal");
      callback?.();
    });

    window.addEventListener("storage", event => {
      if (event.key === DELETED_BOOKINGS_KEY) deletedBookingIds = new Set(readStore(DELETED_BOOKINGS_KEY, []));
      if (event.key === DELETED_EMPLOYEES_KEY) deletedEmployeeIds = new Set(readStore(DELETED_EMPLOYEES_KEY, []));
      if (event.key === DELETED_EXPENSES_KEY) deletedExpenseIds = new Set(readStore(DELETED_EXPENSES_KEY, []));
      if (event.key === STORAGE.expenses) expenses = readStore(STORAGE.expenses, []).filter(expense => !deletedExpenseIds.has(expense.id));
      if (event.key === STORAGE.bookings) bookings = readStore(STORAGE.bookings, createSeedBookings()).filter(booking => !deletedBookingIds.has(booking.id));
      if (event.key === STORAGE.employees) employees = readStore(STORAGE.employees, defaultEmployees).filter(employee => !deletedEmployeeIds.has(employee.id));
      renderAll();
    });
    window.addEventListener("online", () => {
      if (localStorage.getItem(CLEAR_PENDING_KEY) === "1") scheduleRemoteSync();
    });
  }

  document.addEventListener("DOMContentLoaded", () => {
    const localeObserver = new MutationObserver(() => translateContent(document.body));
    localeObserver.observe(document.body, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ["placeholder", "aria-label", "title", "alt", "data-label"] });
    document.getElementById("reportFrom").value = localDate(-30);
    document.getElementById("reportTo").value = localDate();
    document.getElementById("scheduleDate").value = localDate();
    document.getElementById("expenseDate").value = localDate();
    updateClock();
    applySettings();
    bindEvents();
    applySession();
    if (session?.token) loadRemoteState().then(renderAll).catch(() => {
      setSession(null);
      applySession();
      showToast("تعذر الاتصال بالخادم، سجّل الدخول مجدداً عند عودة الاتصال.");
    });
  });
})();
