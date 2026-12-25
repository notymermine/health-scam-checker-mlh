export interface XmlNode {
    name: string;
    children: XmlNode[];
    text: string;
}
export declare function parseXml(xml: string): XmlNode;
export declare function nodes(node: XmlNode, name: string): XmlNode[];
export declare const value: (node: XmlNode, name: string) => string | undefined;
