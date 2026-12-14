import { Link } from "react-router-dom";
import {
    ArrowLeft,
    ArrowUpRight,
    MapPin,
    MessageCircle,
    PackageCheck,
    Phone,
    ShieldCheck,
    Sparkles,
    Store,
    Truck,
} from "lucide-react";
import { StorefrontNavbar } from "../../components/layout/StorefrontNavbar";

const SHOP_PHONE_DISPLAY = "+254 797 878 277";
const SHOP_PHONE_RAW = "254797878277";
const TIKTOK_HANDLE = "URBANDRIFT KWA KATUU";
const TIKTOK_URL = "https://www.tiktok.com/search?q=urbandrift%20kwa%20katuu";
const INSTAGRAM_HANDLE = ".KYALO3541";
const INSTAGRAM_URL = "https://www.instagram.com/kyalo3541/";

export function AboutUsPage() {
    return (
        <div className="min-h-screen bg-white text-zinc-900">
            <StorefrontNavbar />

            <main className="mx-auto max-w-5xl px-4 py-8 sm:px-6 lg:px-8">
                <div className="mb-6">
                    <Link
                        to="/"
                        className="inline-flex items-center gap-1.5 text-xs font-semibold text-zinc-500 hover:text-zinc-950"
                    >
                        <ArrowLeft className="h-3.5 w-3.5" />
                        Back to Shop
                    </Link>
                    <p className="mt-3 text-[11px] font-extrabold uppercase tracking-[0.22em] text-zinc-500">
                        Urban Vibes · Vintage Soul
                    </p>
                    <h1 className="mt-1 text-3xl font-extrabold tracking-tight text-zinc-950 sm:text-4xl">
                        About Urban Drift
                    </h1>
                    <p className="mt-2 max-w-2xl text-xs leading-relaxed text-zinc-600 sm:text-sm">
                        Curating modern streetwear alongside timeless vintage pieces from
                        our flagship stall in Emali—built for authentic fit, everyday
                        confidence, and reliable nationwide delivery across Kenya.
                    </p>
                </div>

                {/* Main Two-Column Story + Contact & Socials */}
                <div className="grid gap-6 lg:grid-cols-12">
                    {/* Brand Story */}
                    <section className="rounded-2xl border border-zinc-200 bg-[#F6F5F2] p-6 sm:p-8 lg:col-span-7">
                        <h2 className="text-xs font-extrabold uppercase tracking-wider text-zinc-950">
                            Our Story &amp; Approach
                        </h2>
                        <h3 className="mt-2 text-lg font-extrabold tracking-tight text-zinc-950 sm:text-xl">
                            Urban Vibes, Vintage Soul
                        </h3>
                        <p className="mt-3 text-xs leading-relaxed text-zinc-700 sm:text-sm">
                            Urban Drift was founded to bring standout contemporary
                            streetwear and hand-selected vintage staples under one roof.
                            Whether you walk into our shop in Emali or browse our live
                            catalogue online, every piece is vetted for fabric quality,
                            clean condition, and true-to-size fit.
                        </p>
                        <p className="mt-3 text-xs leading-relaxed text-zinc-700 sm:text-sm">
                            We combine the personal touch of an in-person boutique with
                            instant M-Pesa checkout, transparent order tracking, and
                            flexible handoff options to wherever you are.
                        </p>

                        <div className="mt-6 grid gap-3 sm:grid-cols-3">
                            <div className="rounded-xl border border-zinc-200 bg-white p-4">
                                <Sparkles className="h-4 w-4 text-zinc-950" />
                                <p className="mt-2 text-xs font-extrabold text-zinc-950">
                                    Curated Drops
                                </p>
                                <p className="mt-1 text-[11px] leading-relaxed text-zinc-500">
                                    Fresh street essentials and one-of-a-kind vintage
                                    finds.
                                </p>
                            </div>
                            <div className="rounded-xl border border-zinc-200 bg-white p-4">
                                <Truck className="h-4 w-4 text-zinc-950" />
                                <p className="mt-2 text-xs font-extrabold text-zinc-950">
                                    Flexible Handoff
                                </p>
                                <p className="mt-1 text-[11px] leading-relaxed text-zinc-500">
                                    Shop pickup, local rider, matatu SACCO &amp; parcel
                                    courier.
                                </p>
                            </div>
                            <div className="rounded-xl border border-zinc-200 bg-white p-4">
                                <ShieldCheck className="h-4 w-4 text-emerald-600" />
                                <p className="mt-2 text-xs font-extrabold text-zinc-950">
                                    7-Day Guarantee
                                </p>
                                <p className="mt-1 text-[11px] leading-relaxed text-zinc-500">
                                    Easy size exchanges or refunds within 7 days of
                                    purchase.
                                </p>
                            </div>
                        </div>

                        <div className="mt-6 flex flex-wrap items-center gap-3 pt-2">
                            <Link
                                to="/"
                                className="inline-flex items-center justify-center rounded-xl bg-zinc-950 px-5 py-2.5 text-xs font-bold uppercase tracking-wider text-white transition hover:bg-zinc-800"
                            >
                                Browse Collection
                            </Link>
                            <a
                                href={`https://wa.me/${SHOP_PHONE_RAW}?text=${encodeURIComponent(
                                    "Hi Urban Drift! I'd like to inquire about an item."
                                )}`}
                                target="_blank"
                                rel="noreferrer"
                                className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-zinc-300 bg-white px-4 py-2.5 text-xs font-bold text-zinc-950 transition hover:border-zinc-950"
                            >
                                <MessageCircle className="h-3.5 w-3.5 text-emerald-600" />
                                Chat on WhatsApp
                            </a>
                        </div>
                    </section>

                    {/* Visit & Connect — Socials, Phone & Physical Shop */}
                    <section className="rounded-2xl border border-zinc-200 bg-white p-6 sm:p-8 lg:col-span-5">
                        <h2 className="text-xs font-extrabold uppercase tracking-wider text-zinc-950">
                            Visit &amp; Connect
                        </h2>
                        <p className="mt-1 text-xs text-zinc-500">
                            Follow our latest drops or reach the shop directly.
                        </p>

                        <div className="mt-5 space-y-3">
                            {/* TikTok */}
                            <a
                                href={TIKTOK_URL}
                                target="_blank"
                                rel="noreferrer"
                                className="group flex items-center justify-between gap-3 rounded-xl border border-zinc-200 bg-[#F6F5F2] p-3.5 transition hover:border-zinc-950"
                            >
                                <div className="flex items-center gap-3">
                                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-zinc-950 text-[11px] font-extrabold text-white">
                                        TT
                                    </span>
                                    <div>
                                        <p className="text-[11px] font-bold uppercase tracking-wider text-zinc-500">
                                            TikTok
                                        </p>
                                        <p className="text-xs font-extrabold text-zinc-950">
                                            {TIKTOK_HANDLE}
                                        </p>
                                    </div>
                                </div>
                                <ArrowUpRight className="h-4 w-4 text-zinc-400 transition group-hover:text-zinc-950" />
                            </a>

                            {/* Instagram */}
                            <a
                                href={INSTAGRAM_URL}
                                target="_blank"
                                rel="noreferrer"
                                className="group flex items-center justify-between gap-3 rounded-xl border border-zinc-200 bg-[#F6F5F2] p-3.5 transition hover:border-zinc-950"
                            >
                                <div className="flex items-center gap-3">
                                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-zinc-950 text-[11px] font-extrabold text-white">
                                        IG
                                    </span>
                                    <div>
                                        <p className="text-[11px] font-bold uppercase tracking-wider text-zinc-500">
                                            Instagram
                                        </p>
                                        <p className="text-xs font-extrabold text-zinc-950">
                                            {INSTAGRAM_HANDLE}
                                        </p>
                                    </div>
                                </div>
                                <ArrowUpRight className="h-4 w-4 text-zinc-400 transition group-hover:text-zinc-950" />
                            </a>

                            {/* Phone / WhatsApp */}
                            <a
                                href={`tel:+${SHOP_PHONE_RAW}`}
                                className="group flex items-center justify-between gap-3 rounded-xl border border-zinc-200 bg-[#F6F5F2] p-3.5 transition hover:border-zinc-950"
                            >
                                <div className="flex items-center gap-3">
                                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-zinc-950 text-white">
                                        <Phone className="h-4 w-4" />
                                    </span>
                                    <div>
                                        <p className="text-[11px] font-bold uppercase tracking-wider text-zinc-500">
                                            Call / WhatsApp
                                        </p>
                                        <p className="font-mono text-xs font-extrabold text-zinc-950">
                                            {SHOP_PHONE_DISPLAY}
                                        </p>
                                    </div>
                                </div>
                                <ArrowUpRight className="h-4 w-4 text-zinc-400 transition group-hover:text-zinc-950" />
                            </a>

                            {/* Physical Location */}
                            <div className="flex items-start gap-3 rounded-xl border border-zinc-200 bg-[#F6F5F2] p-3.5">
                                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-zinc-950 text-white">
                                    <MapPin className="h-4 w-4" />
                                </span>
                                <div>
                                    <p className="text-[11px] font-bold uppercase tracking-wider text-zinc-500">
                                        Physical Shop — Emali
                                    </p>
                                    <p className="text-xs font-extrabold text-zinc-950">
                                        Emali Supermarket, 1st Floor — Stall F1
                                    </p>
                                    <p className="mt-1 text-[11px] leading-relaxed text-zinc-600">
                                        Walk in to try items on, pick up online orders, or
                                        confirm stock in person.
                                    </p>
                                </div>
                            </div>
                        </div>
                    </section>
                </div>

                {/* How Shopping With Urban Drift Works */}
                <section className="mt-6 rounded-2xl border border-zinc-200 bg-white p-6 sm:p-8">
                    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-100 pb-4">
                        <div>
                            <h2 className="text-xs font-extrabold uppercase tracking-wider text-zinc-950">
                                How Shopping Works
                            </h2>
                            <p className="mt-0.5 text-xs text-zinc-500">
                                Seamless ordering from Emali to your doorstep.
                            </p>
                        </div>
                        <Link
                            to="/returns"
                            className="text-xs font-bold text-zinc-950 underline underline-offset-4 hover:text-zinc-700"
                        >
                            Returns &amp; Exchanges Policy
                        </Link>
                    </div>

                    <div className="mt-5 grid gap-4 sm:grid-cols-3">
                        <div className="rounded-xl border border-zinc-200 bg-[#F6F5F2] p-4">
                            <div className="flex items-center gap-2">
                                <Store className="h-4 w-4 text-zinc-950" />
                                <h3 className="text-xs font-extrabold text-zinc-950">
                                    1. Shop Online or In-Store
                                </h3>
                            </div>
                            <p className="mt-2 text-xs leading-relaxed text-zinc-600">
                                Order online with instant M-Pesa STK Push checkout or visit
                                us at Emali Supermarket, 1st Floor, Stall F1[cite: 1].
                            </p>
                        </div>

                        <div className="rounded-xl border border-zinc-200 bg-[#F6F5F2] p-4">
                            <div className="flex items-center gap-2">
                                <PackageCheck className="h-4 w-4 text-zinc-950" />
                                <h3 className="text-xs font-extrabold text-zinc-950">
                                    2. Fast Dispatch &amp; Pickup
                                </h3>
                            </div>
                            <p className="mt-2 text-xs leading-relaxed text-zinc-600">
                                Choose in-shop pickup at Stall F1, local rider delivery, or
                                matatu SACCO / parcel courier across Kenya[cite: 1].
                            </p>
                        </div>

                        <div className="rounded-xl border border-zinc-200 bg-[#F6F5F2] p-4">
                            <div className="flex items-center gap-2">
                                <ShieldCheck className="h-4 w-4 text-emerald-600" />
                                <h3 className="text-xs font-extrabold text-zinc-950">
                                    3. 7-Day Fit &amp; Quality Support
                                </h3>
                            </div>
                            <p className="mt-2 text-xs leading-relaxed text-zinc-600">
                                Need a size swap or refund? Submit a verified claim within
                                7 days of purchase for prompt owner review.
                            </p>
                        </div>
                    </div>
                </section>
            </main>
        </div>
    );
}