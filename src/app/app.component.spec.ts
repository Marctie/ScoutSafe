import { CUSTOM_ELEMENTS_SCHEMA, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { SwUpdate } from '@angular/service-worker';
import { ToastController } from '@ionic/angular';
import { AppComponent } from './app.component';
import { UiService } from './condivisi/ui.service';
import { AuthService } from './services/auth.service';
import { DispositivoService } from './services/dispositivo.service';
import { NotificheService } from './services/notifiche.service';
import { ScortaService } from './services/scorta.service';
import { TracciamentoService } from './services/tracciamento.service';
import { UsciteService } from './services/uscite.service';

describe('AppComponent', () => {
  it('si apre, registra l\'avvio e mostra una volta gli avvisi delle uscite', () => {
    const traccia = jasmine.createSpyObj('traccia', ['evento', 'errore', 'invia']);
    const ui = jasmine.createSpyObj('ui', ['dici']);
    const avviso = signal<string | null>('Non permesso');
    TestBed.configureTestingModule({
      declarations: [AppComponent], schemas: [CUSTOM_ELEMENTS_SCHEMA],
      providers: [
        { provide: SwUpdate, useValue: { isEnabled: false } }, { provide: ToastController, useValue: {} }, { provide: UiService, useValue: ui },
        { provide: DispositivoService, useValue: { installata: true } }, { provide: NotificheService, useValue: { controlla: async () => undefined } },
        { provide: ScortaService, useValue: { superata: () => false } }, { provide: AuthService, useValue: { utente: () => null } }, { provide: TracciamentoService, useValue: traccia }, { provide: UsciteService, useValue: { avviso } },
      ],
    });
    const f = TestBed.createComponent(AppComponent);
    f.detectChanges();
    expect(f.componentInstance).toBeTruthy();
    expect(traccia.evento).toHaveBeenCalledOnceWith('app_aperta', { installata: true });
    expect(ui.dici).toHaveBeenCalledOnceWith('Non permesso', 'warning', 6000);
    expect(avviso()).toBeNull();
  });
});
