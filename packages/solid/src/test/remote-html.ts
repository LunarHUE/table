/**
 * What `await renderToStream` gives for `Runs`: the settled markup, then the
 * script that hands the fetched page to the client. The server test checks
 * this string and the hydration test starts from it, as with `serverHtml`.
 */
export const runsMarkup =
  '<section _hk=100001 aria-busy="false"><ul><li _hk=10000200>a</li><li _hk=10000210>b</li></ul><p class="page">1/3</p><button type="button" class="next">Next</button></section>';

export const runsScript = String.raw`(self.$R=self.$R||{})[""]=[];_$HY.r["0"]=$R[0]=($R[1]=($R[2]=() => {
	const resolver = {
		p: 0,
		s: 0,
		f: 0
	};
	resolver.p = new Promise((resolve, reject) => {
		resolver.s = resolve;
		resolver.f = reject;
	});
	return resolver;
})()).p;_$HY.r["100_fr"]=$R[3]=($R[4]=$R[2]()).p;($R[9]=(resolver, data) => {
	resolver.s(data);
	resolver.p.s = 1;
	resolver.p.v = data;
})($R[1],$R[5]={rows:$R[6]=[$R[7]={id:"a"},$R[8]={id:"b"}],total:5,key:"{\"pagination\":{\"pageIndex\":0,\"pageSize\":2},\"sorting\":[]}"});$R[9]($R[4],!0);`;
