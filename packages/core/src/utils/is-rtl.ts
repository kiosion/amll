const STRONG_DIRECTIONAL = /[\p{L}\p{Nl}]/u;
const RTL_SCRIPT =
	/[\p{Script=Arabic}\p{Script=Hebrew}\p{Script=Syriac}\p{Script=Thaana}\p{Script=Nko}\p{Script=Samaritan}\p{Script=Mandaic}\p{Script=Adlam}]/u;

/** Returns whether the first strong directional character of `text` is right-to-left. */
export const isRTL = (text: string): boolean => {
	const strong = text.match(STRONG_DIRECTIONAL);
	return !!strong && RTL_SCRIPT.test(strong[0]);
};
