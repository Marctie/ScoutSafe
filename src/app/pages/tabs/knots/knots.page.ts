import { Component, inject } from '@angular/core';
import { FormBuilder, FormGroup, Validators } from '@angular/forms';
import { KnotRecommendationService } from '../../../services/knot-recommendation.service';
import { CommonModule } from '@angular/common';
import { ReactiveFormsModule } from '@angular/forms';
import { IonicModule } from '@ionic/angular';
import { CampoService } from '../../../services/campo.service';
import { TracciamentoService } from '../../../services/tracciamento.service';
import { KnotResult, KnotQuery } from '../../../models/knot.model';

@Component({
  selector: 'app-knots',
  templateUrl: './knots.page.html',
  standalone: true,
  imports: [CommonModule, ReactiveFormsModule, IonicModule]
})
export class KnotsPage {
  private fb = inject(FormBuilder);
  private knotSvc = inject(KnotRecommendationService);
  private campo = inject(CampoService);
  private tracciamento = inject(TracciamentoService);

  form: FormGroup;
  results: KnotResult[] = [];
  searched = false;
  expandedKnot: string | null = null;

  constructor() {
    this.form = this.fb.group({
      useCase: ['anchor', Validators.required],
      ropeCondition: ['dry', Validators.required],
      ropeType: ['synthetic', Validators.required],
      loadType: ['static', Validators.required],
      experience: ['beginner', Validators.required],
      purpose: ['tent', Validators.required],
      windIntensity: ['none', Validators.required]
    });
    if (this.campo.domanda) {
      this.form.patchValue(this.campo.domanda);
      this.results = this.campo.nodi;
      this.searched = true;
    }
  }

  search() {
    if (this.form.invalid) return;
    const query = this.form.value as KnotQuery;
    this.results = this.knotSvc.getRecommendations(query);
    this.campo.salvaNodi(this.results, query);
    this.tracciamento.evento('nodi_cercati');
    this.searched = true;
    this.expandedKnot = this.results[0]?.knot.id ?? null;
  }

  toggle(id: string) {
    this.expandedKnot = this.expandedKnot === id ? null : id;
  }

  scoreColor(score: number): string {
    if (score >= 70) return '#1f7a3f';
    if (score >= 40) return '#8a5a00';
    return '#c5283d';
  }

  difficultyColor(d: string): string {
    return d === 'facile' ? '#2dd36f' : d === 'medio' ? '#ffc409' : '#eb445a';
  }
}
