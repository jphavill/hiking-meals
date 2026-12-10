import { DOCUMENT } from '@angular/common';
import { Component, inject } from '@angular/core';
import { RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';

@Component({
  selector: 'app-root', standalone: true, imports: [RouterLink, RouterLinkActive, RouterOutlet],
  template: `<header><a class="brand" routerLink="/">△ Hiking Meals</a><span class="tagline">Less weight. More trail.</span></header>
    <nav aria-label="Main navigation">@for (link of links; track link[0]) {
      <a [routerLink]="link[0]" routerLinkActive="active" [routerLinkActiveOptions]="{exact: link[0] === '/'}">{{link[1]}}</a>
    }</nav><main><router-outlet /></main><footer>
      @if (publicPath) { Shared planner · Anyone can view and edit saved plans }
      @else { Trail food planner }
      · All nutrition is planning data, not medical advice.
    </footer>`
})
export class AppComponent {
  readonly publicPath = new URL(inject(DOCUMENT).baseURI).pathname !== '/';
  links = [['/', 'Trips'], ['/foods', 'Food explorer'], ['/recipes', 'Recipes'], ['/templates', 'Day templates'], ['/imports', 'Import'], ['/compare', 'Compare']];
}
