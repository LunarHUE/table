/**
 * What the server renders for `HydratedTable`. Solid's server and browser
 * builds can't load in one test project, so the server test checks this
 * string and the hydration test starts from it.
 */
export const serverHtml = [
  '<table _hk=1>',
  '<thead>',
  '<tr _hk=200>',
  '<th _hk=20100><input _hk=201050 type="checkbox" class="select-all" data-indeterminate="false"></th>',
  '<th _hk=20110>Name</th>',
  '<th _hk=20120>Age</th>',
  '<th _hk=20130>Joined</th></tr></thead>',
  '<tbody>',
  '<tr _hk=400>',
  '<td _hk=40100><input _hk=401050 type="checkbox" class="select" data-row="u1"></td>',
  '<td _hk=40110>Ada</td>',
  '<td _hk=40120><span _hk=401250><!--$-->36<!--/--><!--$--><!--/--></span></td>',
  '<td _hk=40130><time _hk=401350>2020-01-02</time></td></tr>',
  '<tr _hk=410>',
  '<td _hk=41100><input _hk=411050 type="checkbox" class="select" data-row="u2"></td>',
  '<td _hk=41110>Bea</td>',
  '<td _hk=41120><span _hk=411250><!--$-->29<!--/--><!--$--><!--/--></span></td>',
  '<td _hk=41130><time _hk=411350>2021-03-04</time></td></tr></tbody>',
  '</table>',
].join("");
