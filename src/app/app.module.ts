import { registerLocaleData } from '@angular/common';
import { provideHttpClient } from '@angular/common/http';
import it from '@angular/common/locales/it';
import { ErrorHandler, LOCALE_ID, NgModule } from '@angular/core';
import { BrowserModule } from '@angular/platform-browser';
import { RouteReuseStrategy } from '@angular/router';
import { ServiceWorkerModule } from '@angular/service-worker';
import { IonicModule, IonicRouteStrategy } from '@ionic/angular';
import { environment } from '../environments/environment';
import { AppRoutingModule } from './app-routing.module';
import { AppComponent } from './app.component';
import { GestoreErrori } from './services/tracciamento.service';
import './icone';

registerLocaleData(it);

@NgModule({
  declarations: [AppComponent],
  imports: [
    BrowserModule, IonicModule.forRoot({ backButtonText: 'Indietro' }), AppRoutingModule,
    // subito: chi apre l'app una volta sola e poi parte deve averla gia' tutta sul telefono
    ServiceWorkerModule.register('ngsw-worker.js', { enabled: environment.production, registrationStrategy: 'registerImmediately' }),
  ],
  providers: [provideHttpClient(), { provide: RouteReuseStrategy, useClass: IonicRouteStrategy }, { provide: LOCALE_ID, useValue: 'it' }, { provide: ErrorHandler, useClass: GestoreErrori }],
  bootstrap: [AppComponent],
})
export class AppModule {}
