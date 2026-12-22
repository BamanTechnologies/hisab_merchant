<script lang="ts">
	import "../app.css";
	import favicon from "$lib/assets/favicon.svg";
	import ToastHost from "$lib/ToastHost.svelte";
	import NotificationBell from "$lib/components/NotificationBell.svelte";
	import SubscriptionWarningBar from "$lib/components/SubscriptionWarningBar.svelte";
	import { subscriptionSnapshot, subscriptionStore } from "$lib/subscription/client";
	import { browser } from "$app/environment";
	import { navigating, page } from "$app/state";
	import { goto } from "$app/navigation";
	import { onMount } from "svelte";
	import type { LayoutData } from "./$types";
	import {
		ArrowLeftRight,
		BarChart3,
		Globe,
		LayoutDashboard,
		LogOut,
		Menu,
		Moon,
		Package,
		PanelLeftClose,
		PanelLeftOpen,
		Receipt,
		Settings,
		ShoppingCart,
		ShoppingBag,
		Sun,
		Users,
		Wallet,
		X,
	} from "@lucide/svelte";
	import { cn } from "$lib/utils.js";
	import { _ } from "svelte-i18n";
	import { localeAbbr, locale } from "$lib/i18n/index.js";
	import { updateLocale, resetLanguageSync, syncLocaleWithAccount } from "$lib/i18n/sync";
	import { showToast } from "$lib/toast";
	import { isTokenExpired } from "$lib/auth";
	import { ensurePushNotifications } from "$lib/notification/push-notification";

	let { data, children }: { data: LayoutData; children: import("svelte").Snippet } =
		$props();

	function shellVisible(): boolean {
		const serverOk = data.merchantContext != null;
		if (!browser) return serverOk;
		return serverOk || !!localStorage.getItem("authToken");
	}

	let isAuthenticated = $state(shellVisible());
	let sidebarOpen = $state(false);
	let sidebarCollapsed = $state(false);
	let theme = $state<"light" | "dark">("light");
	let showLanguageDropdown = $state(false);

	const langOptions = [
		{ value: "en", label: "English",     abbr: "ENG" },
		{ value: "am", label: "አማርኛ",        abbr: "AMH" },
		{ value: "om", label: "Afaan Oromoo", abbr: "ORO" },
	];

	const APP_PREFIXES = [
		"/dashboard",
		"/products",
		"/stocks",
		"/stock-transfers",
		"/transfers",
		"/orders",
		"/customers",
		"/payments",
		"/expenses",
		"/reports",
		"/settings",
	] as const;

	const isAppShellRoute = $derived(
		APP_PREFIXES.some((prefix) => page.url.pathname.startsWith(prefix)),
	);

	const navItems = $derived.by(() => {
		const items = [
			{ href: "/dashboard", label: $_('navDashboard'), icon: LayoutDashboard, match: "/dashboard" },
			{ href: "/products", label: $_('navProducts'), icon: ShoppingBag, match: "/products" },
			{ href: "/stocks", label: $_('navStocks'), icon: Package, match: "/stocks" },
			{ href: "/transfers", label: $_('navTransfers'), icon: ArrowLeftRight, match: "/transfers" },
			{ href: "/orders", label: $_('navOrders'), icon: ShoppingCart, match: "/orders" },
			{ href: "/customers", label: $_('navCustomers'), icon: Users, match: "/customers" },
			{ href: "/payments", label: $_('navPayments'), icon: Wallet, match: "/payments" },
			{ href: "/expenses", label: $_('navExpenses'), icon: Receipt, match: "/expenses" },
			{ href: "/reports", label: $_('navReports'), icon: BarChart3, match: "/reports" },
			{ href: "/settings", label: $_('navSettings'), icon: Settings, match: "/settings" },
		] as const;
		if (data.merchantContext?.routeAccess.products === false) {
			return items.filter((item) => item.href !== "/products");
		}
		return items;
	});

	const subscriptionBarVisible = $derived(
		$subscriptionStore.loaded &&
			$subscriptionSnapshot.showWarningBar &&
			!!$subscriptionSnapshot.warningMessage,
	);

	$effect(() => {
		const serverOk = data.merchantContext != null;
		if (!browser) {
			isAuthenticated = serverOk;
			return;
		}
		isAuthenticated = serverOk || !!localStorage.getItem("authToken");
	});

	$effect(() => {
		if (!browser) return;
		if (!isAuthenticated) {
			resetLanguageSync();
			return;
		}
		void syncLocaleWithAccount();
	});

	// Register the Firebase device token (and attach message listeners) as soon as
	// the user is authenticated, including right after a fresh sign-in navigation.
	$effect(() => {
		if (!browser || !isAuthenticated) return;
		void ensurePushNotifications();
	});

	$effect.pre(() => {
		if (data.merchantContext) {
			subscriptionStore.setFromServer(data.subscriptionLoad);
			return;
		}
		subscriptionStore.reset();
	});

	$effect(() => {
		if (!browser) return;
		document.body.classList.toggle("merchant-app-active", isAppShellRoute);
		document.documentElement.classList.toggle("merchant-zoom", isAppShellRoute);
		return () => {
			document.body.classList.remove("merchant-app-active");
			document.documentElement.classList.remove("merchant-zoom");
		};
	});

	// Dark mode only applies inside the dashboard shell; landing/auth keep their own look.
	$effect(() => {
		if (!browser) return;
		document.documentElement.classList.toggle(
			"dark",
			isAppShellRoute && theme === "dark",
		);
	});

	// Close the mobile drawer whenever the route changes.
	$effect(() => {
		void page.url.pathname;
		sidebarOpen = false;
	});

	// Lock body scroll while the mobile drawer is open.
	$effect(() => {
		if (!browser) return;
		document.body.style.overflow = sidebarOpen ? "hidden" : "";
		return () => {
			document.body.style.overflow = "";
		};
	});

	onMount(() => {
		theme = localStorage.getItem("theme") === "dark" ? "dark" : "light";
		sidebarCollapsed = localStorage.getItem("sidebarCollapsed") === "1";

		const token = localStorage.getItem("authToken");
		if (token) {
			document.cookie = `authToken=${token}; path=/; secure; samesite=strict`;
			const branchId = localStorage.getItem("merchantBranchId");
			if (branchId) {
				document.cookie = `merchantBranchId=${branchId}; path=/; secure; samesite=strict`;
			}
		}

		const path = page.url.pathname;
		const needsAuth = APP_PREFIXES.some((prefix) => path.startsWith(prefix));
		if (needsAuth && token && isTokenExpired(token)) {
			handleSessionExpired();
		} else if (!token && data.merchantContext == null && needsAuth) {
			goto("/sign-in");
		}
	});

	// Session-expiry middleware: whenever the user navigates to a protected
	// page, validate the JWT `exp` claim and force a logout if it has passed.
	$effect(() => {
		if (!browser) return;
		const to = navigating.to;
		if (!to) return;
		const needsAuth = APP_PREFIXES.some((prefix) =>
			to.url.pathname.startsWith(prefix),
		);
		if (!needsAuth) return;
		const token = localStorage.getItem("authToken");
		if (token && isTokenExpired(token)) {
			handleSessionExpired();
		}
	});

	function toggleTheme() {
		theme = theme === "dark" ? "light" : "dark";
		if (browser) localStorage.setItem("theme", theme);
	}

	function toggleSidebar() {
		if (browser && window.innerWidth >= 1024) {
			sidebarCollapsed = !sidebarCollapsed;
			if (browser) {
				localStorage.setItem("sidebarCollapsed", sidebarCollapsed ? "1" : "0");
			}
		} else {
			sidebarOpen = true;
		}
	}

	function clearAuthStorage() {
		localStorage.removeItem("authToken");
		localStorage.removeItem("merchantBranchId");
		document.cookie =
			"authToken=; path=/; expires=Thu, 01 Jan 1970 00:00:00 GMT";
		document.cookie =
			"merchantBranchId=; path=/; expires=Thu, 01 Jan 1970 00:00:00 GMT";
	}

	function handleLogout() {
		subscriptionStore.reset();
		clearAuthStorage();
		isAuthenticated = false;
		goto("/sign-in");
	}

	function handleSessionExpired() {
		subscriptionStore.reset();
		clearAuthStorage();
		isAuthenticated = false;
		showToast("Session expired", "error");
		goto("/sign-in");
	}
</script>

<svelte:head>
	<link rel="icon" href={favicon} />
</svelte:head>

<ToastHost />

<svelte:window
	onkeydown={(e) => {
		if (e.key === "Escape") sidebarOpen = false;
	}}
/>

{#if isAppShellRoute}
	<div class="merchant-app flex min-h-screen bg-[#F8F9FA] font-[Raleway,sans-serif] text-gray-900 dark:bg-[#0b1220] dark:text-gray-100">
		{#if sidebarOpen}
			<button
				type="button"
				class="fixed inset-0 z-40 bg-black/40 lg:hidden"
				aria-label="Close navigation"
				onclick={() => (sidebarOpen = false)}
			></button>
		{/if}

		<aside
			class={cn(
				"fixed inset-y-0 left-0 z-50 flex h-dvh w-[260px] shrink-0 flex-col border-r border-gray-200 bg-white px-3 pb-5 pt-5 transition-all duration-300 ease-in-out dark:border-white/10 dark:bg-[#0f172a] lg:sticky lg:top-0 lg:z-auto lg:h-screen lg:translate-x-0",
				sidebarOpen ? "translate-x-0" : "-translate-x-full",
				sidebarCollapsed ? "lg:w-[76px] lg:px-2" : "lg:w-[260px]",
			)}
			aria-label="Main navigation"
		>
			<div class={cn("-mt-4 mb-6 flex shrink-0 items-center justify-between gap-2 px-2", sidebarCollapsed && "lg:mb-5")}>
				<a
					href="/"
					class={cn("flex items-center", sidebarCollapsed && "lg:hidden")}
					aria-label="Go to homepage"
				>
					<img
						src="/logonew.png"
						alt="Bamanstock"
						class="-mt-4 h-14 w-auto max-w-full object-cover md:h-20"
					/>
				</a>
				<button
					type="button"
					class="-mr-1 flex size-9 items-center justify-center rounded-lg text-gray-500 hover:bg-gray-100 dark:text-gray-400 dark:hover:bg-white/5 lg:hidden"
					aria-label="Close menu"
					onclick={() => (sidebarOpen = false)}
				>
					<X size={20} strokeWidth={2} />
				</button>
			</div>

			<nav class="flex flex-1 flex-col gap-0.5 overflow-y-auto overscroll-contain">
				{#each navItems as item}
					{@const Icon = item.icon}
					{@const active = page.url.pathname.startsWith(item.match)}
					<a
						href={item.href}
						title={item.label}
						class={cn(
							"relative flex items-center gap-3 rounded-r-lg py-2.5 pl-4 pr-3 text-sm font-medium transition",
							sidebarCollapsed && "lg:justify-center lg:px-0",
							active
								? "bg-[#F0F7FF] font-semibold text-[#4DA0E6] dark:bg-[#4DA0E6]/15"
								: "text-gray-600 hover:bg-gray-50 hover:text-gray-900 dark:text-gray-300 dark:hover:bg-white/5 dark:hover:text-white",
						)}
					>
						{#if active}
							<span
								class="absolute bottom-2 left-0 top-2 w-0.5 rounded-full bg-[#4DA0E6]"
								aria-hidden="true"
							></span>
						{/if}
						<Icon size={20} strokeWidth={2} class={active ? "text-[#4DA0E6]" : "text-gray-500 dark:text-gray-400"} />
						<span class={cn("truncate", sidebarCollapsed && "lg:hidden")}>{item.label}</span>
					</a>
				{/each}
			</nav>

			<div class="mt-auto flex flex-col gap-1 border-t border-gray-100 pt-4 dark:border-white/10">
				<button
					type="button"
					class={cn(
						"flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium text-gray-600 transition hover:bg-gray-50 hover:text-gray-900 dark:text-gray-300 dark:hover:bg-white/5 dark:hover:text-white",
						sidebarCollapsed && "lg:justify-center lg:px-0",
					)}
					onclick={toggleTheme}
					aria-pressed={theme === "dark"}
				>
					{#if theme === "dark"}
						<Sun size={20} strokeWidth={2} class="text-[#4DA0E6]" />
						<span class={cn(sidebarCollapsed && "lg:hidden")}>{$_('lightMode')}</span>
					{:else}
						<Moon size={20} strokeWidth={2} class="text-gray-500" />
						<span class={cn(sidebarCollapsed && "lg:hidden")}>{$_('darkMode')}</span>
					{/if}
				</button>
				<div class="relative">
					<button
						type="button"
						class={cn(
							"flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium text-gray-600 transition hover:bg-gray-50 hover:text-gray-900 dark:text-gray-300 dark:hover:bg-white/5 dark:hover:text-white",
							sidebarCollapsed && "lg:justify-center lg:px-0",
						)}
						onclick={() => (showLanguageDropdown = !showLanguageDropdown)}
						aria-label="Switch language"
					>
						<Globe size={20} strokeWidth={2} class="text-gray-500 dark:text-gray-400" />
						<span class={cn(sidebarCollapsed && "lg:hidden")}>{localeAbbr($locale)}</span>
					</button>
					{#if showLanguageDropdown}
						<div class="absolute bottom-full left-0 mb-2 w-44 rounded-xl border border-gray-200 bg-white shadow-lg dark:border-white/10 dark:bg-[#0f172a] z-50 overflow-hidden">
							{#each langOptions as opt}
								<button
									type="button"
									class="w-full text-left px-4 py-2.5 text-sm transition-colors hover:bg-gray-50 dark:hover:bg-white/5 {$locale === opt.value ? 'text-[#4DA0E6] font-medium' : 'text-gray-700 dark:text-gray-300'}"
									onclick={() => { updateLocale(opt.value); showLanguageDropdown = false; }}
								>
									<span class="mr-2 font-mono text-xs text-gray-400">{opt.abbr}</span>{opt.label}
								</button>
							{/each}
						</div>
					{/if}
				</div>
				<button
					type="button"
					class={cn(
						"flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium text-[#D15B7A] transition hover:bg-red-50 dark:hover:bg-red-500/10",
						sidebarCollapsed && "lg:justify-center lg:px-0",
					)}
					onclick={handleLogout}
				>
					<LogOut size={20} strokeWidth={2} />
					<span class={cn(sidebarCollapsed && "lg:hidden")}>{$_('logout')}</span>
				</button>
			</div>
		</aside>

		<div class="flex min-w-0 flex-1 flex-col">
			<div class="sticky top-0 z-30 shrink-0">
				<header
					class="relative z-20 flex items-center gap-3 border-b border-gray-200 bg-white/95 px-4 py-2.5 backdrop-blur-sm dark:border-white/10 dark:bg-[#0f172a]/95"
				>
				<button
					type="button"
					class="flex size-10 items-center justify-center rounded-lg text-gray-600 hover:bg-gray-100 dark:text-gray-300 dark:hover:bg-white/5"
					aria-label="Toggle sidebar"
					aria-expanded={sidebarOpen || !sidebarCollapsed}
					onclick={toggleSidebar}
				>
					<Menu size={22} strokeWidth={2} class="lg:hidden" />
					{#if sidebarCollapsed}
						<PanelLeftOpen size={22} strokeWidth={2} class="hidden lg:block" />
					{:else}
						<PanelLeftClose size={22} strokeWidth={2} class="hidden lg:block" />
					{/if}
				</button>
				<a href="/" class="flex items-center lg:hidden" aria-label="Go to homepage">
					<img
						src="/logonew.png"
						alt="Bamanstock"
						class="h-14 w-auto max-w-full object-cover md:h-20"
					/>
				</a>
				<div class="ml-auto flex items-center gap-1">
				{#if isAuthenticated}
					<NotificationBell />
				{/if}
				<button
					type="button"
					class="flex size-10 items-center justify-center rounded-lg text-gray-600 hover:bg-gray-100 dark:text-gray-300 dark:hover:bg-white/5"
					aria-label={theme === "dark" ? "Switch to light mode" : "Switch to dark mode"}
					aria-pressed={theme === "dark"}
					onclick={toggleTheme}
				>
					{#if theme === "dark"}
						<Sun size={20} strokeWidth={2} />
					{:else}
						<Moon size={20} strokeWidth={2} />
					{/if}
				</button>
			</div>
			</header>

				{#if isAuthenticated && subscriptionBarVisible}
					<SubscriptionWarningBar />
				{/if}
			</div>

			<main class="relative min-w-0 flex-1 p-4 pb-16 sm:p-6">
				{#if navigating.to}
					<div
						class="loading-bar"
						aria-busy="true"
						aria-live="polite"
						role="status"
					>
						<span class="sr-only">{$_('loadingPage')}</span>
					</div>
				{/if}
				{@render children?.()}
			</main>
		</div>
	</div>
{:else}
	{@render children?.()}
{/if}

<style>
	:global(body:not(.merchant-app-active)) {
		margin: 0;
		background: linear-gradient(180deg, #0f172a 0%, #0b1220 100%);
		color: #e5e7eb;
	}

	:global(body:not(.merchant-app-active) dialog) {
		color: #e5e7eb;
	}

	:global(body:not(.merchant-app-active) dialog :is(h1, h2, h3, h4)) {
		color: #f8fafc;
	}

	:global(body.merchant-app-active) {
		margin: 0;
		background: #f8f9fa;
		color: #111827;
	}

	:global(html.dark body.merchant-app-active) {
		background: #0b1220;
		color: #f3f4f6;
	}

	.sr-only {
		position: absolute;
		width: 1px;
		height: 1px;
		padding: 0;
		margin: -1px;
		overflow: hidden;
		clip: rect(0, 0, 0, 0);
		white-space: nowrap;
		border: 0;
	}

	.loading-bar {
		position: fixed;
		top: 0;
		left: 0;
		right: 0;
		z-index: 60;
		height: 3px;
		background: linear-gradient(90deg, transparent 0%, #4DA0E6 30%, #4DA0E6 70%, transparent 100%);
		background-size: 200% 100%;
		animation: loading-bar 1.2s ease-in-out infinite;
	}

	@keyframes loading-bar {
		0% { background-position: 200% 0; }
		100% { background-position: -200% 0; }
	}
</style>
