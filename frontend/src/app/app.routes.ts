import { Routes } from '@angular/router';
import { FoodsComponent } from './features/foods/foods.component';
import { DashboardComponent } from './features/dashboard/dashboard.component';
import { RecipesComponent } from './features/recipes/recipes.component';
import { TemplatesComponent } from './features/templates/templates.component';
import { TripComponent } from './features/trips/trip.component';
import { ImportsComponent } from './features/imports/imports.component';
import { CompareComponent } from './features/comparisons/compare.component';
export const routes: Routes = [
  {path:'',component:DashboardComponent}, {path:'foods',component:FoodsComponent},
  {path:'recipes',component:RecipesComponent},{path:'templates',component:TemplatesComponent},
  {path:'imports',component:ImportsComponent},
  {path:'compare',component:CompareComponent},
  {path:'trips/:id',component:TripComponent,canDeactivate:[(c:TripComponent)=>!c.hasUnsaved()||confirm('Leave with unsaved changes? Meal drafts are kept in this browser; unsaved notes are not.')]},
  {path:'**',redirectTo:''}
];
