import { NgModule } from '@angular/core';
import { PreloadAllModules, RouterModule, Routes } from '@angular/router';
import { authGuard } from './guards/auth.guard';

const routes: Routes = [
  { path: '', redirectTo: '/tabs/uscite', pathMatch: 'full' },
  { path: 'auth/login', loadComponent: () => import('./pages/auth/login.page').then(m => m.LoginPage) },
  { path: 'auth/registrati', loadComponent: () => import('./pages/auth/registrati.page').then(m => m.RegistratiPage) },
  { path: 'auth/recupera', loadComponent: () => import('./pages/auth/recupera.page').then(m => m.RecuperaPage) },
  { path: 'guida', loadComponent: () => import('./pages/guida/guida.page').then(m => m.GuidaPage) },
  { path: 'invito/:codice', canActivate: [authGuard], loadComponent: () => import('./pages/invito/invito.page').then(m => m.InvitoPage) },
  {
    path: 'tabs', canActivate: [authGuard], loadComponent: () => import('./pages/tabs/tabs.page').then(m => m.TabsPage),
    children: [
      { path: 'uscite', loadComponent: () => import('./pages/uscite/uscite.page').then(m => m.UscitePage) },
      { path: 'uscite/nuova', loadComponent: () => import('./pages/uscite/modulo-uscita.page').then(m => m.ModuloUscitaPage) },
      { path: 'uscite/:id', loadComponent: () => import('./pages/uscite/uscita.page').then(m => m.UscitaPage) },
      { path: 'uscite/:id/modifica', loadComponent: () => import('./pages/uscite/modulo-uscita.page').then(m => m.ModuloUscitaPage) },
      { path: 'setup', loadComponent: () => import('./pages/tabs/setup/setup.page').then(m => m.SetupPage) },
      { path: 'knots', loadComponent: () => import('./pages/tabs/knots/knots.page').then(m => m.KnotsPage) },
      { path: 'risks', loadComponent: () => import('./pages/tabs/risks/risks.page').then(m => m.RisksPage) },
      { path: 'report', loadComponent: () => import('./pages/tabs/report/report.page').then(m => m.ReportPage) },
      { path: 'history', loadComponent: () => import('./pages/tabs/history/history.page').then(m => m.HistoryPage) },
      { path: 'profile', loadComponent: () => import('./pages/tabs/profile/profile.page').then(m => m.ProfilePage) },
      { path: '', redirectTo: 'uscite', pathMatch: 'full' },
    ],
  },
  { path: '**', redirectTo: '/tabs/uscite' },
];

@NgModule({ imports: [RouterModule.forRoot(routes, { useHash: true, preloadingStrategy: PreloadAllModules })], exports: [RouterModule] })
export class AppRoutingModule {}
